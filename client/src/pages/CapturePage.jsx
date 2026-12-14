import { useId, useState } from "react";
import { Inbox, Plus, Trash2, ArrowRight } from "lucide-react";

import { useTasks } from "../context/TaskContext";
import { useAuth } from "../context/AuthContext";
import { isSessionCurrent } from "../services/sessionUtils";
import { EmptyState, Feedback } from "../components/ui/Feedback";
import { PageHeader } from "../components/ui/Page";
import { Badge, Button, Card, FormControl } from "../components/ui/Primitives";

export default function CapturePage({ embedded = false }) {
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

    const newCapture = {
      id: crypto.randomUUID(),
      title: capturedTitle,
      description: description.trim(),
      createdAt: new Date().toISOString(),
    };
    setCaptures((current) => [newCapture, ...current]);
    setTitle("");
    setDescription("");
    setFieldError("");
  }

  async function handleConvertToTask(capture) {
    const requestSession = session;
    if (savingId || !isSessionCurrent(requestSession)) return;

    setSavingId(capture.id);
    setActionError("");

    try {
      const createdTask = await addTask({
        title: capture.title,
        description: capture.description || "Captured from your inbox.",
        category: "Personal",
        priority: "Medium",
        dueDate: "",
        estimatedMinutes: "30",
      });
      if (createdTask && isSessionCurrent(requestSession)) {
        setCaptures((current) => current.filter((item) => item.id !== capture.id));
      }
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        setActionError(error.message || "Unable to add this capture to tasks.");
      }
    } finally {
      if (isSessionCurrent(requestSession)) setSavingId(null);
    }
  }

  return (
    <section className={embedded ? "space-y-4 p-3" : "space-y-6"}>
      {!embedded && (
        <PageHeader title="Capture" description="Save an idea or task, then decide what belongs in My Tasks." />
      )}

      <Card as="form" onSubmit={handleCapture} className={embedded ? "space-y-4 p-3" : "space-y-4 p-5 sm:p-6"}>
        <h2 className="font-semibold text-ink">Quick capture</h2>
        <FormControl
          id={`${fieldId}-title`}
          label="What do you want to remember?"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            setFieldError("");
          }}
          placeholder="e.g. Send the draft agenda"
          maxLength={100}
          error={fieldError}
        />
        <FormControl
          as="textarea"
          id={`${fieldId}-description`}
          label="Additional details (optional)"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={3}
          maxLength={500}
        />
        <div className="flex justify-end">
          <Button type="submit">
            <Plus size={18} aria-hidden="true" /> Capture item
          </Button>
        </div>
      </Card>

      <section aria-labelledby={`${fieldId}-inbox`} className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id={`${fieldId}-inbox`} className="text-lg font-bold text-ink">Inbox</h2>
          <Badge tone="success">{captures.length} {captures.length === 1 ? "item" : "items"}</Badge>
        </div>
        <p className="text-sm text-muted">Captures stay here until you leave this page or add them to My Tasks.</p>
        {actionError && <Feedback tone="error">{actionError}</Feedback>}

        {captures.length === 0 ? (
          <EmptyState icon={Inbox} title="Your inbox is empty" description="New captures appear here." />
        ) : (
          <div className="space-y-3">
            {captures.map((capture) => (
              <Card as="article" key={capture.id} className="space-y-3 p-4">
                <h3 className="font-semibold wrap-anywhere text-ink">{capture.title}</h3>
                {capture.description && (
                  <p className="whitespace-pre-wrap wrap-anywhere text-sm text-muted">{capture.description}</p>
                )}
                <p className="text-xs text-muted">Captured {new Date(capture.createdAt).toLocaleDateString()}</p>
                <div className="flex flex-wrap items-center gap-1">
                  <Button variant="secondary" disabled={savingId !== null} onClick={() => void handleConvertToTask(capture)}>
                    {savingId === capture.id ? "Adding to tasks…" : "Add to tasks"}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    className="ui-icon-button text-error"
                    disabled={savingId === capture.id}
                    onClick={() => setCaptures((current) => current.filter((item) => item.id !== capture.id))}
                    aria-label={`Delete ${capture.title}`}
                  >
                    <Trash2 size={17} aria-hidden="true" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
