import { useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpFromLine,
  Camera,
  FileText,
  Image as ImageIcon,
  Plus,
  Sparkles,
  Trash2,
  WandSparkles,
  X,
} from "lucide-react";

import { useTasks } from "../context/TaskContext";
import { useAuth } from "../context/AuthContext";
import { isSessionCurrent } from "../services/sessionUtils";
import {
  breakdownCaptureTask,
  extractCaptureFile,
  extractCaptureText,
} from "../services/captureService";
import { SessionChangedError } from "../services/api";
import { Feedback, LoadingState } from "../components/ui/Feedback";
import { PageHeader } from "../components/ui/Page";
import { Badge, Button, Card, FormControl } from "../components/ui/Primitives";

const MAX_FILE_BYTES = 5_000_000;
const MAX_TEXT_LENGTH = 10_000;
const MAX_SUBTASKS = 8;
const CATEGORIES = ["personal", "education", "work", "project", "other"];
const PRIORITIES = ["low", "medium", "high"];
const CAPTURE_MODE_DETAILS = {
  text: "Text capture is ready. Type or paste a note, then choose Extract tasks with AI.",
  camera: "Camera capture is selected. Choose Take a photo to open your device camera.",
  image: "Image upload is selected. Choose an image to open the file picker.",
  pdf: "PDF upload is selected. Choose a PDF to open the file picker.",
};

function createId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function normalizeDraft(draft) {
  return {
    id: createId(),
    title: draft.title || "",
    description: draft.description || "",
    dueDate: draft.due_date || draft.dueDate || "",
    category: draft.category || "personal",
    priority: draft.priority || "medium",
    estimatedMinutes: draft.estimated_minutes ?? draft.estimatedMinutes ?? "",
    warnings: Array.isArray(draft.warnings) ? draft.warnings : [],
    selected: false,
    subtasks: (draft.subtasks || []).slice(0, MAX_SUBTASKS).map((subtask) => ({
      id: createId(),
      title: subtask.title || "",
      estimatedMinutes: subtask.estimated_minutes ?? subtask.estimatedMinutes ?? "",
      selected: false,
    })),
  };
}

function taskMatchesDraft(task, draft) {
  const taskSubtasks = (task.subtasks || []).map((item) => item.title.trim());
  const draftSubtasks = draft.subtasks.filter((item) => item.selected).map((item) => item.title.trim());
  return task.title?.trim() === draft.title.trim() &&
    (task.description || "").trim() === draft.description.trim() &&
    draftSubtasks.every((title) => taskSubtasks.includes(title));
}

function fileError(file) {
  if (!file) return "";
  const validExtension = /\.(jpe?g|png|pdf)$/i.test(file.name);
  const validMime = ["image/jpeg", "image/png", "application/pdf"].includes(file.type) || (!file.type && validExtension);
  if (!validMime || !validExtension) return "Choose a JPEG, PNG or PDF file.";
  if (file.size > MAX_FILE_BYTES) return "Files must be 5 MB or smaller.";
  return "";
}

function describeExtractionError(error) {
  if (error?.status === 413 || error?.status === 415) {
    return "This file could not be processed. Use a JPEG or PNG under 5 MB, or an unencrypted text-layer PDF with up to 10 pages.";
  }
  return error?.message || "We couldn't extract tasks. Your content is still here—try again or add a task manually.";
}

function CaptureWorkflow() {
  const { addTask, refreshTasks } = useTasks();
  const { session } = useAuth();
  const fieldId = useId();
  const requestedMode = new URLSearchParams(window.location.search).get("mode");
  const captureMode = Object.hasOwn(CAPTURE_MODE_DETAILS, requestedMode) ? requestedMode : null;
  const cameraInput = useRef(null);
  const fileInput = useRef(null);
  const savingRef = useRef(false);
  const uncertainWrites = useRef(new Map());

  const [captureText, setCaptureText] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualDescription, setManualDescription] = useState("");
  const [manualError, setManualError] = useState("");
  const [drafts, setDrafts] = useState([]);
  const [captureWarnings, setCaptureWarnings] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileErrorMessage, setFileErrorMessage] = useState("");
  const [extractionError, setExtractionError] = useState("");
  const [isExtracting, setIsExtracting] = useState(false);
  const [breakdownId, setBreakdownId] = useState(null);
  const [breakdownError, setBreakdownError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => {
    if (captureMode === "text") {
      document.getElementById(`${fieldId}-source`)?.focus();
    } else if (captureMode === "camera") {
      document.getElementById(`${fieldId}-camera-action`)?.focus();
    } else if (captureMode === "image" || captureMode === "pdf") {
      document.getElementById(`${fieldId}-file-action`)?.focus();
    }
  }, [captureMode, fieldId]);

  function updateDraft(id, changes) {
    setDrafts((current) => current.map((draft) => draft.id === id ? { ...draft, ...changes } : draft));
  }

  function updateSubtask(draftId, subtaskId, changes) {
    setDrafts((current) => current.map((draft) => draft.id === draftId ? {
      ...draft,
      subtasks: draft.subtasks.map((subtask) => subtask.id === subtaskId ? { ...subtask, ...changes } : subtask),
    } : draft));
  }

  function addSubtask(draftId) {
    setDrafts((current) => current.map((draft) => {
      if (draft.id !== draftId || draft.subtasks.length >= MAX_SUBTASKS) return draft;
      return { ...draft, subtasks: [...draft.subtasks, { id: createId(), title: "", estimatedMinutes: "", selected: false }] };
    }));
  }

  function addManualDraft(event) {
    event.preventDefault();
    const title = manualTitle.trim();
    if (title.length < 2 || title.length > 100) {
      setManualError("Task titles must be 2–100 characters.");
      return;
    }
    setDrafts((current) => [normalizeDraft({ title, description: manualDescription.trim() }), ...current]);
    setManualTitle("");
    setManualDescription("");
    setManualError("");
    setSavedNotice("");
  }

  function appendExtracted(result) {
    const extracted = (result?.drafts || []).map(normalizeDraft);
    setDrafts((current) => [...extracted, ...current]);
    setCaptureWarnings(Array.isArray(result?.warnings) ? result.warnings : []);
    setSavedNotice("");
    setExtractionError("");
    if (extracted.length === 0) {
      setExtractionError("No tasks were found. Try adding a task manually or edit your text and try again.");
    }
  }

  async function runExtraction(request) {
    const requestSession = session;
    if (isExtracting || !isSessionCurrent(requestSession)) return;
    setIsExtracting(true);
    setExtractionError("");
    setSaveError("");
    try {
      const result = await request(requestSession);
      if (!isSessionCurrent(requestSession)) return;
      appendExtracted(result);
    } catch (error) {
      if (isSessionCurrent(requestSession) && !(error instanceof SessionChangedError)) {
        setExtractionError(describeExtractionError(error));
      }
    } finally {
      if (isSessionCurrent(requestSession)) setIsExtracting(false);
    }
  }

  function handleFileChange(event) {
    const file = event.target.files?.[0] || null;
    event.target.value = "";
    const validationError = fileError(file);
    setFileErrorMessage(validationError);
    const acceptedFile = validationError ? null : file;
    setSelectedFile(acceptedFile);
    setPreviewUrl(acceptedFile?.type.startsWith("image/") ? URL.createObjectURL(acceptedFile) : "");
    setExtractionError("");
  }

  function handleExtractText() {
    const text = captureText.trim();
    if (!text || text.length > MAX_TEXT_LENGTH) {
      setExtractionError(text ? "Text must be 10,000 characters or fewer." : "Add some text before asking AI to find tasks.");
      return;
    }
    void runExtraction((requestSession) => extractCaptureText(requestSession, text));
  }

  function handleExtractFile() {
    if (!selectedFile) {
      setFileErrorMessage("Choose a file first.");
      return;
    }
    void runExtraction((requestSession) => extractCaptureFile(requestSession, selectedFile));
  }

  async function handleBreakdown(draft) {
    const requestSession = session;
    if (breakdownId || !isSessionCurrent(requestSession)) return;
    setBreakdownId(draft.id);
    setBreakdownError("");
    try {
      const result = await breakdownCaptureTask(requestSession, draft);
      if (!isSessionCurrent(requestSession)) return;
      const candidates = (result?.subtasks || []).slice(0, MAX_SUBTASKS - draft.subtasks.length);
      setDrafts((current) => current.map((item) => item.id === draft.id ? {
        ...item,
        warnings: [...item.warnings, ...(result?.warnings || [])],
        subtasks: [...item.subtasks, ...candidates.map((subtask) => ({
          id: createId(),
          title: subtask.title || "",
          estimatedMinutes: subtask.estimated_minutes ?? "",
          selected: false,
        }))],
      } : item));
      if (candidates.length === 0 && draft.subtasks.length < MAX_SUBTASKS) {
        setBreakdownError("AI didn't suggest any subtasks. You can add them manually.");
      }
    } catch (error) {
      if (isSessionCurrent(requestSession)) setBreakdownError(error.message || "Unable to suggest subtasks. Try again or add them manually.");
    } finally {
      if (isSessionCurrent(requestSession)) setBreakdownId(null);
    }
  }

  async function reconcileUncertain(selectedDrafts, requestSession) {
    const waiting = selectedDrafts.filter((draft) => uncertainWrites.current.has(draft.id));
    if (waiting.length === 0) return { ready: selectedDrafts, reconciled: [] };
    const canonical = await refreshTasks();
    if (!canonical || !isSessionCurrent(requestSession)) {
      return { ready: [], reconciled: [], error: "We couldn't verify a previous save. Try refreshing your tasks before retrying." };
    }
    const reconciled = [];
    const ready = [];
    waiting.forEach((draft) => {
      const baseline = uncertainWrites.current.get(draft.id);
      const match = canonical.find((task) => !baseline.has(task.id) && taskMatchesDraft(task, draft));
      if (match) {
        reconciled.push(draft.id);
        uncertainWrites.current.delete(draft.id);
      } else {
        uncertainWrites.current.delete(draft.id);
        ready.push(draft);
      }
    });
    return {
      ready: [...selectedDrafts.filter((draft) => !uncertainWrites.current.has(draft.id) && !reconciled.includes(draft.id) && !waiting.includes(draft)), ...ready],
      reconciled,
    };
  }

  async function confirmSelected(onlyDraftId) {
    if (savingRef.current) return;
    const requestSession = session;
    if (!isSessionCurrent(requestSession)) return;
    const selectedDrafts = drafts.filter((draft) => onlyDraftId ? draft.id === onlyDraftId : draft.selected);
    if (!selectedDrafts.length) {
      setSaveError("Select at least one task draft to save.");
      return;
    }
    const invalidDraft = selectedDrafts.find((draft) => {
      const invalidEstimate = (value) => value !== "" && (!Number.isInteger(Number(value)) || Number(value) < 1 || Number(value) > 1440);
      return draft.title.trim().length < 2 || draft.title.trim().length > 100 ||
        draft.description.length > 500 || invalidEstimate(draft.estimatedMinutes) ||
        draft.subtasks.some((subtask) => subtask.selected && (
          subtask.title.trim().length < 2 || subtask.title.trim().length > 100 || invalidEstimate(subtask.estimatedMinutes)
        ));
    });
    if (invalidDraft) {
      setSaveError("Check the selected task and subtask fields. Titles need 2–100 characters, descriptions up to 500, and estimates must be whole minutes from 1–1,440.");
      return;
    }
    savingRef.current = true;
    setIsSaving(true);
    setSaveError("");
    setSavedNotice("");
    const baselineTasks = await refreshTasks();
    if (!baselineTasks || !isSessionCurrent(requestSession)) {
      if (isSessionCurrent(requestSession)) setSaveError("We couldn't refresh your current tasks. Your drafts are safe; try again before confirming.");
      savingRef.current = false;
      if (isSessionCurrent(requestSession)) setIsSaving(false);
      return;
    }
    const existingIds = new Set(baselineTasks.map((task) => task.id));
    let { ready, reconciled, error: reconciliationError } = await reconcileUncertain(selectedDrafts, requestSession);
    if (reconciliationError) {
      if (isSessionCurrent(requestSession)) setSaveError(reconciliationError);
      savingRef.current = false;
      setIsSaving(false);
      return;
    }

    const completedIds = [...reconciled];
    const failed = [];
    for (const draft of ready) {
      if (!isSessionCurrent(requestSession)) break;
      const subtasks = draft.subtasks.filter((subtask) => subtask.selected && subtask.title.trim()).slice(0, MAX_SUBTASKS);
      try {
        const created = await addTask({
          title: draft.title.trim(),
          description: draft.description.trim(),
          category: draft.category,
          priority: draft.priority,
          status: "Pending",
          dueDate: draft.dueDate || "",
          estimatedMinutes: draft.estimatedMinutes === "" ? "" : Number(draft.estimatedMinutes),
          subtasks: subtasks.map((subtask) => ({
            title: subtask.title.trim(),
            estimatedMinutes: subtask.estimatedMinutes === "" ? "" : Number(subtask.estimatedMinutes),
          })),
        });
        if (!isSessionCurrent(requestSession)) break;
        if (created) {
          completedIds.push(draft.id);
          if (created.id) existingIds.add(created.id);
        }
        else failed.push(draft);
      } catch (error) {
        if (!isSessionCurrent(requestSession)) break;
        if (!error.status || error.status >= 500) {
          uncertainWrites.current.set(draft.id, new Set(existingIds));
          const canonical = await refreshTasks();
          if (canonical && isSessionCurrent(requestSession)) {
            const match = canonical.find((task) => !existingIds.has(task.id) && taskMatchesDraft(task, draft));
            if (match) {
              completedIds.push(draft.id);
              uncertainWrites.current.delete(draft.id);
              continue;
            }
            uncertainWrites.current.delete(draft.id);
          }
        }
        failed.push(draft);
      }
    }

    if (isSessionCurrent(requestSession)) {
      if (completedIds.length) {
        setDrafts((current) => current.filter((draft) => !completedIds.includes(draft.id)));
        await refreshTasks();
      }
      if (failed.length) {
        const uncertainCount = failed.filter((draft) => uncertainWrites.current.has(draft.id)).length;
        setSaveError(uncertainCount
          ? `${uncertainCount} save${uncertainCount === 1 ? " is" : "s are"} unconfirmed. Your draft${uncertainCount === 1 ? " remains" : "s remain"}; task state will be checked before any retry.`
          : failed.length === selectedDrafts.length
            ? "Nothing was saved. Your drafts are unchanged. Review the error and retry when ready."
            : `${completedIds.length} saved. ${failed.length} draft${failed.length === 1 ? " remains" : "s remain"} in review and can be retried.`);
      } else if (completedIds.length) {
        setSavedNotice(`${completedIds.length} task${completedIds.length === 1 ? "" : "s"} saved to My Tasks.`);
      }
      if (onlyDraftId && failed.length === 0) {
        setDrafts((current) => current.map((draft) => draft.id === onlyDraftId ? { ...draft, selected: false } : draft));
      }
    }
    savingRef.current = false;
    if (isSessionCurrent(requestSession)) setIsSaving(false);
  }

  const selectedCount = drafts.filter((draft) => draft.selected).length;
  const canExtractText = captureText.trim().length > 0 && captureText.length <= MAX_TEXT_LENGTH;

  return (
    <section className="space-y-6">
      <PageHeader title="Capture" description="Turn a note, photo or document into task drafts. Nothing is saved until you confirm it." />
      {captureMode && <Feedback tone="info">{CAPTURE_MODE_DETAILS[captureMode]}</Feedback>}

      <Card className="space-y-5 p-4 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold text-ink">Start with what’s on your mind</h2>
          <p className="mt-1 text-sm leading-6 text-muted">AI can suggest tasks from your content. Review and edit every draft before anything is saved.</p>
        </div>
        <div className="space-y-3">
          <FormControl
            as="textarea"
            id={`${fieldId}-source`}
            label="Paste or type notes"
            hint={`${captureText.length.toLocaleString()} / ${MAX_TEXT_LENGTH.toLocaleString()} characters. Avoid adding sensitive information.`}
            value={captureText}
            onChange={(event) => setCaptureText(event.target.value.slice(0, MAX_TEXT_LENGTH + 1))}
            rows={5}
            maxLength={MAX_TEXT_LENGTH + 1}
            placeholder="e.g. Prepare the showcase by Thursday. Bring the demo phone."
          />
          <div className="flex flex-wrap gap-2">
            <Button onClick={handleExtractText} disabled={!canExtractText || isExtracting}>
              <Sparkles size={17} aria-hidden="true" /> Extract tasks with AI
            </Button>
            <Button variant="secondary" onClick={() => { setManualError(""); document.getElementById(`${fieldId}-manual-title`)?.focus(); }}>
              <Plus size={17} aria-hidden="true" /> Add a task manually
            </Button>
          </div>
        </div>

        <div className="border-t border-line pt-4">
          <h3 className="font-semibold text-ink">Add a photo or PDF</h3>
          <p className="mt-1 text-sm text-muted">JPEG or PNG (up to 5 MB and 16 megapixels), or a supported text-layer PDF up to 5 MB. PDFs must be unencrypted, no more than 10 pages and contain selectable text.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button id={`${fieldId}-camera-action`} variant="secondary" onClick={() => cameraInput.current?.click()} disabled={isExtracting}>
              <Camera size={17} aria-hidden="true" /> Take a photo
            </Button>
            <Button id={`${fieldId}-file-action`} variant="secondary" onClick={() => fileInput.current?.click()} disabled={isExtracting}>
              <ArrowUpFromLine size={17} aria-hidden="true" /> {captureMode === "image" ? "Choose image" : captureMode === "pdf" ? "Choose PDF" : "Choose file"}
            </Button>
            <input ref={cameraInput} className="sr-only" type="file" accept="image/jpeg,image/png" capture="environment" aria-label="Take a photo" onChange={handleFileChange} />
            <input ref={fileInput} className="sr-only" type="file" accept={captureMode === "image" ? "image/jpeg,image/png" : captureMode === "pdf" ? "application/pdf" : "image/jpeg,image/png,application/pdf"} aria-label="Choose image or PDF file" onChange={handleFileChange} />
          </div>
          {fileErrorMessage && <p role="alert" className="mt-2 text-sm text-error">{fileErrorMessage}</p>}
          {selectedFile && (
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-page p-3">
              {previewUrl && selectedFile.type.startsWith("image/") ? <img src={previewUrl} alt="Selected image preview" className="h-16 w-16 rounded-lg object-cover" /> : selectedFile.type === "application/pdf" ? <span className="ui-icon-tile"><FileText size={22} aria-hidden="true" /></span> : <span className="ui-icon-tile"><ImageIcon size={22} aria-hidden="true" /></span>}
              <div className="min-w-0 flex-1">
                <p className="break-all text-sm font-semibold text-ink">{selectedFile.name}</p>
                <p className="text-xs text-muted">{(selectedFile.size / 1_000_000).toFixed(2)} MB · {selectedFile.type === "application/pdf" ? "PDF document" : "Image"}</p>
              </div>
              <Button variant="ghost" className="ui-icon-button" aria-label="Remove selected file" onClick={() => { setSelectedFile(null); setPreviewUrl(""); setFileErrorMessage(""); }}><X size={18} aria-hidden="true" /></Button>
              <Button onClick={handleExtractFile} disabled={isExtracting}><Sparkles size={16} aria-hidden="true" /> Extract from file</Button>
            </div>
          )}
        </div>
        <div className="rounded-xl bg-soft-green p-3 text-sm leading-6 text-primary">
          Your content is processed by AI to suggest tasks. It is not saved as a task unless you select and confirm a draft.
        </div>
        {isExtracting && <LoadingState>Reading your content and finding possible tasks…</LoadingState>}
        {extractionError && <Feedback tone="error">{extractionError} {selectedFile ? <button className="ml-1 font-semibold underline" onClick={handleExtractFile}>Retry</button> : canExtractText && <button className="ml-1 font-semibold underline" onClick={handleExtractText}>Retry</button>}</Feedback>}
      </Card>

      <Card as="form" onSubmit={addManualDraft} className="space-y-4 p-4 sm:p-5">
        <div>
          <h2 className="font-semibold text-ink">Manual entry</h2>
          <p className="mt-1 text-sm text-muted">Add a draft yourself if you don’t want to use AI.</p>
        </div>
        <FormControl
          id={`${fieldId}-manual-title`}
          label="What do you want to remember?"
          value={manualTitle}
          onChange={(event) => { setManualTitle(event.target.value); setManualError(""); }}
          placeholder="e.g. Send the draft agenda"
          maxLength={100}
          error={manualError}
        />
        <FormControl as="textarea" id={`${fieldId}-manual-description`} label="Additional details (optional)" value={manualDescription} onChange={(event) => setManualDescription(event.target.value)} rows={2} maxLength={500} />
        <div className="flex justify-end"><Button type="submit"><Plus size={17} aria-hidden="true" /> Capture item</Button></div>
      </Card>

      {(captureWarnings.length > 0) && <Feedback tone="warning"><AlertTriangle size={18} aria-hidden="true" /><div><strong>Notes from extraction</strong><ul className="mt-1 list-disc pl-5">{captureWarnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}</ul></div></Feedback>}

      <section aria-labelledby={`${fieldId}-review`} className="space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id={`${fieldId}-review`} className="text-xl font-bold text-ink">Review drafts</h2>
            <p className="mt-1 text-sm text-muted">Edit what you need. Select only the tasks and subtasks you want to save.</p>
          </div>
          <Badge tone="success">{drafts.length} {drafts.length === 1 ? "draft" : "drafts"}</Badge>
        </header>
        {savedNotice && <Feedback tone="success">{savedNotice}</Feedback>}
        {saveError && <Feedback tone="error">{saveError}</Feedback>}
        {breakdownError && <Feedback tone="warning">{breakdownError}</Feedback>}

        {drafts.length === 0 ? (
          <Card className="p-6 text-center">
            <span className="mx-auto ui-icon-tile"><WandSparkles size={22} aria-hidden="true" /></span>
            <h3 className="mt-3 font-semibold text-ink">Your review queue is empty</h3>
            <p className="mt-1 text-sm text-muted">Extract tasks from content or add one manually. Your drafts stay only in this session.</p>
          </Card>
        ) : (
          <>
            {drafts.map((draft, draftIndex) => (
              <Card as="article" key={draft.id} className="space-y-4 p-4 sm:p-5">
                <fieldset disabled={isSaving} className="min-w-0 space-y-4">
                <div className="flex items-start gap-3">
                  <input className="mt-1 h-5 w-5 accent-primary" type="checkbox" aria-label={`Select ${draft.title || `draft ${draftIndex + 1}`} to save`} checked={draft.selected} onChange={(event) => updateDraft(draft.id, { selected: event.target.checked })} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">Draft {draftIndex + 1}</p>
                    {draft.title && <p className="mt-1 wrap-break-word font-semibold text-ink">{draft.title}</p>}
                    <p className="mt-1 text-sm text-muted">This task is not saved yet.</p>
                  </div>
                  <Button variant="ghost" className="ui-icon-button text-error" aria-label={`Discard ${draft.title || `draft ${draftIndex + 1}`}`} onClick={() => { uncertainWrites.current.delete(draft.id); setDrafts((current) => current.filter((item) => item.id !== draft.id)); }}><Trash2 size={18} aria-hidden="true" /></Button>
                </div>
                {draft.warnings.length > 0 && <Feedback tone="warning"><AlertTriangle size={18} aria-hidden="true" /><div><strong>Check this suggestion</strong><ul className="mt-1 list-disc pl-5">{draft.warnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}</ul></div></Feedback>}
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormControl label="Task title" value={draft.title} onChange={(event) => updateDraft(draft.id, { title: event.target.value })} maxLength={100} />
                  <FormControl as="select" label="Category" value={draft.category} onChange={(event) => updateDraft(draft.id, { category: event.target.value })}>{CATEGORIES.map((category) => <option key={category} value={category}>{category[0].toUpperCase() + category.slice(1)}</option>)}</FormControl>
                  <FormControl as="textarea" label="Description" value={draft.description} onChange={(event) => updateDraft(draft.id, { description: event.target.value })} rows={3} maxLength={500} />
                  <div className="grid grid-cols-2 gap-3">
                    <FormControl as="select" label="Priority" value={draft.priority} onChange={(event) => updateDraft(draft.id, { priority: event.target.value })}>{PRIORITIES.map((priority) => <option key={priority} value={priority}>{priority[0].toUpperCase() + priority.slice(1)}</option>)}</FormControl>
                    <FormControl type="date" label="Deadline" value={draft.dueDate} onChange={(event) => updateDraft(draft.id, { dueDate: event.target.value })} />
                  </div>
                  <FormControl type="number" label="Estimate (minutes)" min="1" max="1440" value={draft.estimatedMinutes} onChange={(event) => updateDraft(draft.id, { estimatedMinutes: event.target.value })} />
                </div>

                <div className="space-y-3 rounded-xl border border-line bg-page p-3 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div><h3 className="font-semibold text-ink">Suggested subtasks</h3><p className="text-xs text-muted">{draft.subtasks.length} / {MAX_SUBTASKS} · select each subtask to include it.</p></div>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" disabled={Boolean(breakdownId) || draft.subtasks.length >= MAX_SUBTASKS} onClick={() => void handleBreakdown(draft)}><Sparkles size={16} aria-hidden="true" /> {breakdownId === draft.id ? "Thinking…" : "Suggest subtasks"}</Button>
                      <Button variant="ghost" disabled={draft.subtasks.length >= MAX_SUBTASKS} onClick={() => addSubtask(draft.id)}><Plus size={16} aria-hidden="true" /> Add subtask</Button>
                    </div>
                  </div>
                  {draft.subtasks.length === 0 && <p className="text-sm text-muted">No subtasks yet. Add your own or ask AI for ideas.</p>}
                  {draft.subtasks.map((subtask, subtaskIndex) => (
                    <div key={subtask.id} className="grid items-end gap-2 sm:grid-cols-[auto_minmax(0,1fr)_8rem_auto]">
                      <input className="mb-3 h-5 w-5 accent-primary" type="checkbox" aria-label={`Select subtask ${subtaskIndex + 1} for ${draft.title}`} checked={subtask.selected} onChange={(event) => updateSubtask(draft.id, subtask.id, { selected: event.target.checked })} />
                      <FormControl label={`Subtask ${subtaskIndex + 1}`} value={subtask.title} onChange={(event) => updateSubtask(draft.id, subtask.id, { title: event.target.value })} maxLength={100} />
                      <FormControl type="number" label="Minutes" min="1" max="1440" value={subtask.estimatedMinutes} onChange={(event) => updateSubtask(draft.id, subtask.id, { estimatedMinutes: event.target.value })} />
                      <Button variant="ghost" className="ui-icon-button text-error" aria-label={`Remove subtask ${subtaskIndex + 1}`} onClick={() => updateDraft(draft.id, { subtasks: draft.subtasks.filter((item) => item.id !== subtask.id) })}><X size={18} aria-hidden="true" /></Button>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
                  <Button variant="secondary" disabled={isSaving || !draft.title.trim()} onClick={() => void confirmSelected(draft.id)}>{isSaving ? "Saving…" : "Save this task"}</Button>
                </div>
                </fieldset>
              </Card>
            ))}
            <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 p-3 shadow-lg backdrop-blur sm:bottom-4 sm:p-4">
              <p className="text-sm font-medium text-ink">{selectedCount} task{selectedCount === 1 ? "" : "s"} selected</p>
              <Button disabled={isSaving || selectedCount === 0} onClick={() => void confirmSelected()}>{isSaving ? "Saving selected tasks…" : `Confirm ${selectedCount || "selected"} task${selectedCount === 1 ? "" : "s"}`}</Button>
            </div>
          </>
        )}
      </section>
    </section>
  );
}

function EmbeddedCaptureInbox() {
  const { addTask } = useTasks();
  const { session } = useAuth();
  const fieldId = useId();
  const [captures, setCaptures] = useState([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [actionError, setActionError] = useState("");
  const [savingId, setSavingId] = useState(null);

  function handleCapture(event) {
    event.preventDefault();
    const capturedTitle = title.trim();
    if (capturedTitle.length < 2 || capturedTitle.length > 100) {
      setFieldError("Enter 2–100 characters.");
      return;
    }
    setCaptures((current) => [{ id: createId(), title: capturedTitle, description: description.trim(), createdAt: new Date().toISOString() }, ...current]);
    setTitle("");
    setDescription("");
    setFieldError("");
  }

  async function handleConvert(capture) {
    const requestSession = session;
    if (savingId || !isSessionCurrent(requestSession)) return;
    setSavingId(capture.id);
    setActionError("");
    try {
      const created = await addTask({
        title: capture.title,
        description: capture.description || "Captured from your inbox.",
        category: "Personal",
        priority: "Medium",
        dueDate: "",
        estimatedMinutes: "30",
      });
      if (created && isSessionCurrent(requestSession)) {
        setCaptures((current) => current.filter((item) => item.id !== capture.id));
      }
    } catch (error) {
      if (isSessionCurrent(requestSession)) setActionError(error.message || "Unable to add this capture to tasks.");
    } finally {
      if (isSessionCurrent(requestSession)) setSavingId(null);
    }
  }

  return (
    <section className="space-y-4 p-3">
      <Card as="form" onSubmit={handleCapture} className="space-y-4 p-3">
        <h2 className="font-semibold text-ink">Quick capture</h2>
        <FormControl id={`${fieldId}-title`} label="What do you want to remember?" value={title} onChange={(event) => { setTitle(event.target.value); setFieldError(""); }} placeholder="e.g. Send the draft agenda" maxLength={100} error={fieldError} />
        <FormControl as="textarea" id={`${fieldId}-description`} label="Additional details (optional)" value={description} onChange={(event) => setDescription(event.target.value)} rows={3} maxLength={500} />
        <div className="flex justify-end"><Button type="submit"><Plus size={18} aria-hidden="true" /> Capture item</Button></div>
      </Card>
      <section aria-labelledby={`${fieldId}-inbox`} className="space-y-3">
        <div className="flex items-center justify-between gap-3"><h2 id={`${fieldId}-inbox`} className="text-lg font-bold text-ink">Inbox</h2><Badge tone="success">{captures.length} {captures.length === 1 ? "item" : "items"}</Badge></div>
        <p className="text-sm text-muted">Captures stay here until you leave this page or add them to My Tasks.</p>
        {actionError && <Feedback tone="error">{actionError}</Feedback>}
        {captures.length === 0 ? <p className="rounded-xl border border-line bg-surface p-5 text-center text-sm text-muted">Your inbox is empty. New captures appear here.</p> : captures.map((capture) => (
          <Card as="article" key={capture.id} className="space-y-3 p-4">
            <h3 className="font-semibold wrap-anywhere text-ink">{capture.title}</h3>
            {capture.description && <p className="whitespace-pre-wrap wrap-anywhere text-sm text-muted">{capture.description}</p>}
            <p className="text-xs text-muted">Captured {new Date(capture.createdAt).toLocaleDateString()}</p>
            <div className="flex flex-wrap items-center gap-1">
              <Button variant="secondary" disabled={savingId !== null} onClick={() => void handleConvert(capture)}>{savingId === capture.id ? "Adding to tasks…" : "Add to tasks"}<ArrowRight size={16} aria-hidden="true" /></Button>
              <Button variant="ghost" className="ui-icon-button text-error" disabled={savingId === capture.id} onClick={() => setCaptures((current) => current.filter((item) => item.id !== capture.id))} aria-label={`Delete ${capture.title}`}><Trash2 size={17} aria-hidden="true" /></Button>
            </div>
          </Card>
        ))}
      </section>
    </section>
  );
}

export default function CapturePage({ embedded = false }) {
  return embedded ? <EmbeddedCaptureInbox /> : <CaptureWorkflow />;
}
