import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useSchedule } from "../../context/ScheduleContext";
import { useTasks } from "../../context/TaskContext";
import { generateScheduleProposal } from "../../services/aiService";
import { isSessionCurrent } from "../../services/sessionUtils";
import { humanDate, interval } from "../planner/calendarDates";
import ScheduleFields from "../planner/ScheduleFields";
import { scheduleFields, validateSchedule } from "../planner/scheduleDraft";
import { useScheduleWrite } from "../planner/useScheduleWrite";
import { Feedback, LoadingState } from "../ui/Feedback";
import Modal from "../ui/Modal";
import { Button, Card, FormControl } from "../ui/Primitives";

export default function AIOrganiser({ open, onClose, onSaved }) {
  const { session } = useAuth();
  const { tasks, taskError, refreshTasks } = useTasks();
  const { isLoadingSchedules, scheduleError, refreshSchedules } = useSchedule();
  const { pending, error, needsCheck, write } = useScheduleWrite();
  const [goal, setGoal] = useState("");
  const [days, setDays] = useState("5");
  const [proposal, setProposal] = useState(null);
  const [editing, setEditing] = useState(null);
  const [validation, setValidation] = useState("");
  const [generating, setGenerating] = useState(false);
  const proposalRequest = useRef(null);
  const reviewRef = useRef(null);
  const reviewing = Boolean(proposal);

  useLayoutEffect(() => {
    if (open && reviewing) reviewRef.current?.focus();
  }, [open, reviewing]);

  useEffect(() => () => proposalRequest.current?.abort(), []);

  async function generate(event) {
    event.preventDefault();
    if (proposalRequest.current || !isSessionCurrent(session)) return;
    const objective = goal.trim();
    if (objective.length < 3) {
      setValidation("Describe your goal in at least three characters.");
      return;
    }
    const request = new AbortController();
    proposalRequest.current = request;
    setGenerating(true);
    setValidation("");
    const current = () => !request.signal.aborted && isSessionCurrent(session);
    try {
      const result = await generateScheduleProposal(
        session,
        { goal: objective, planningDays: Number(days) },
        AbortSignal.any([session.signal, request.signal])
      );
      if (!current()) return;
      setProposal({
        warnings: result.warnings ?? [],
        rows: result.items.map((item, index) => ({
          id: index,
          selected: false,
          value: {
            title: item.title,
            date: item.date,
            startTime: item.start_time,
            endTime: item.end_time,
            category: item.category || "Personal",
            taskId: null,
          },
        })),
      });
    } catch (failure) {
      if (current()) {
        setValidation(failure.status === 429
          ? "You’ve reached the planning limit. Wait before requesting another proposal."
          : failure.message || "Could not generate a schedule. Try again.");
      }
    } finally {
      if (proposalRequest.current === request) proposalRequest.current = null;
      if (current()) setGenerating(false);
    }
  }

  function updateRow(id, changes) {
    setProposal((current) => ({
      ...current,
      rows: current.rows.map((row) => row.id === id ? { ...row, ...changes } : row),
    }));
  }

  async function approve() {
    setValidation("");
    const selected = proposal.rows.filter((row) => row.selected);
    const items = selected.map((row) => scheduleFields(row.value));
    for (const [index, item] of items.entries()) {
      const issue = validateSchedule(item);
      if (issue) {
        setEditing(selected[index].id);
        setValidation(issue);
        return;
      }
    }
    if (items.length || needsCheck) {
      const finished = await write(needsCheck ? undefined : { kind: "batch", items });
      if (finished) {
        const saved = new Set(selected.map((row) => row.id));
        setEditing(null);
        setProposal((current) => {
          const rows = current.rows.filter((row) => !saved.has(row.id));
          return rows.length ? { ...current, rows } : null;
        });
        onSaved?.(finished.items);
        onClose();
      }
    }
  }

  const selectedCount = proposal?.rows.filter((row) => row.selected).length ?? 0;
  const locked = pending || needsCheck;
  return (
    <Modal open={open} title={proposal ? "Review proposed schedule" : "Plan with AI"}
      description={proposal ? "Select the blocks you want to add to your calendar." : "Describe your goal to get calendar suggestions you can edit and approve."}
      onClose={onClose} pending={pending}>
      {validation && <div className="mb-4"><Feedback tone="error">{validation}</Feedback></div>}
      {!proposal ? (
        <form onSubmit={generate} className="space-y-4">
          <FormControl as="textarea" label="Planning goal" rows={3} required minLength={3} maxLength={2000}
            data-initial-focus value={goal} onChange={(event) => setGoal(event.target.value)} disabled={generating} />
          <FormControl as="select" label="Plan ahead" value={days} onChange={(event) => setDays(event.target.value)} disabled={generating}>
            {Array.from({ length: 14 }, (_, index) => (
              <option key={index + 1} value={index + 1}>{index + 1} {index === 0 ? "day" : "days"}</option>
            ))}
          </FormControl>
          {generating && <LoadingState>Preparing your schedule…</LoadingState>}
          <div className="ui-dialog-actions"><Button type="submit" disabled={generating}>Generate proposal</Button></div>
        </form>
      ) : (
        <div className="space-y-4" ref={reviewRef} tabIndex={-1} role="region" aria-label="Proposed blocks">
          {error && <Feedback tone="error">{error}</Feedback>}
          {proposal.warnings.length > 0 && (
            <Feedback tone="warning">
              <div>
                <h3 className="font-semibold">Scheduling warnings</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5 wrap-anywhere">
                  {proposal.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              </div>
            </Feedback>
          )}
          {taskError && <Feedback tone="warning">
            Tasks could not be loaded. <Button variant="ghost" onClick={() => void refreshTasks()}>Retry tasks</Button>
          </Feedback>}
          {scheduleError && !needsCheck && <Feedback tone="warning">
            The calendar could not be loaded. <Button variant="ghost" onClick={() => void refreshSchedules()}>Retry calendar</Button>
          </Feedback>}
          {!proposal.rows.length && <p className="ui-description">There are no blocks to review. Revise your goal or add a block manually.</p>}
          <ul className="space-y-3">
            {proposal.rows.map(({ id, value, selected }) => (
              <Card as="li" key={id} className="min-w-0 space-y-2 p-3 sm:p-4">
                <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl py-2 text-sm text-ink">
                  <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={selected}
                    aria-label={`Select ${value.title || "untitled block"}`} disabled={locked}
                    onChange={(event) => updateRow(id, { selected: event.target.checked })} />
                  <span className="min-w-0 wrap-anywhere">
                    <strong className="block">{value.title || "Untitled block"}</strong>
                    <span className="text-muted">{value.date && humanDate(value.date)} · {interval(value)} · {value.category}</span>
                  </span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" aria-expanded={editing === id} disabled={locked}
                    aria-label={`${editing === id ? "Done editing" : "Edit proposal"} ${value.title}`}
                    onClick={() => setEditing(editing === id ? null : id)}>
                    {editing === id ? "Done editing" : "Edit"}
                  </Button>
                  <Button variant="ghost" disabled={locked} aria-label={`Discard ${value.title}`}
                    onClick={() => setProposal((current) => ({ ...current, rows: current.rows.filter((row) => row.id !== id) }))}>
                    Discard
                  </Button>
                </div>
                {editing === id && <fieldset className="min-w-0 border-t border-line pt-3" disabled={locked}>
                  <ScheduleFields value={value} onChange={(next) => updateRow(id, { value: next })} tasks={tasks} />
                </fieldset>}
              </Card>
            ))}
          </ul>
          <div className="ui-dialog-actions">
            <Button variant="secondary" disabled={locked} onClick={() => {
              setProposal(null);
              setEditing(null);
              setValidation("");
            }}>{proposal.rows.length ? "Discard proposal" : "Revise goal"}</Button>
            {needsCheck ? (
              <Button disabled={pending} onClick={() => void approve()}>Check calendar</Button>
            ) : (
              <Button disabled={!selectedCount || pending || isLoadingSchedules || Boolean(scheduleError)}
                onClick={() => void approve()}>
                {pending ? "Saving…" : selectedCount ? `Approve ${selectedCount} selected` : "Approve selected blocks"}
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
