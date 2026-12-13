
import { useState } from "react";
import {
  Inbox,
  Plus,
  Trash2,
  CheckCircle2,
  ArrowRight,
  Lightbulb,
} from "lucide-react";

import { useTasks } from "../context/TaskContext";
import { useAuth } from "../context/AuthContext";
import { isSessionCurrent } from "../services/sessionUtils";


export default function CapturePage() {
  const { addTask } = useTasks();
  const { session } = useAuth();

  const [captures, setCaptures] = useState([]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");


  // Add a new item to the inbox.
  function handleCapture(event) {
    event.preventDefault();

    if (!title.trim()) {
      setError("Please enter something you want to capture.");
      return;
    }

    const newCapture = {
      id: crypto.randomUUID(),
      title: title.trim(),
      description: description.trim(),
      createdAt: new Date().toISOString(),
    };

    setCaptures((current) => [newCapture, ...current]);

    setTitle("");
    setDescription("");
    setError("");
  }

  // Convert a captured item into a task.
  async function handleConvertToTask(capture) {
    const requestSession = session;
    if (!isSessionCurrent(requestSession)) return;

    try {
      const createdTask = await addTask({
        title: capture.title,
        description: capture.description || "Captured from your inbox.",
        category: "Personal",
        priority: "Medium",
        dueDate: "",
        estimatedMinutes: "30",
      });

      if (!createdTask || !isSessionCurrent(requestSession)) return;

      setCaptures((current) =>
        current.filter((item) => item.id !== capture.id)
      );
    } catch (error) {
      if (isSessionCurrent(requestSession)) {
        setError(error.message || "Unable to add this capture to tasks.");
      }
    }
  }

  // Delete a captured item.
  function handleDelete(id) {
    setCaptures((current) =>
      current.filter((item) => item.id !== id)
    );
  }

  return (
    <section className="mx-auto max-w-5xl space-y-8">

      {/* Page heading */}
      <div>
        <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
          <Inbox size={24} aria-hidden="true" />
        </div>

        <h1 className="text-2xl font-bold text-ink">
          Capture
        </h1>

        <p className="mt-2 text-sm text-muted">
          Quickly save ideas, tasks and things you don't
          want to forget.
        </p>
      </div>

      {/* Capture form */}
      <form
        onSubmit={handleCapture}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="mb-4 flex items-center gap-2">
          <Lightbulb
            size={19}
            className="text-brand-600"
            aria-hidden="true"
          />

          <h2 className="font-semibold text-ink">
            Quick capture
          </h2>
        </div>

        <div className="space-y-4">
          <div>
            <label
              htmlFor="capture-title"
              className="mb-2 block text-sm font-medium text-slate-700"
            >
              What do you want to remember?
            </label>

            <input
              id="capture-title"
              type="text"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                setError("");
              }}
              placeholder="e.g. Prepare for BCH 205 exam"
              maxLength={120}
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "capture-error" : undefined}
            />
          </div>

          <div>
            <label
              htmlFor="capture-description"
              className="mb-2 block text-sm font-medium text-slate-700"
            >
              Additional details (optional)
            </label>

            <textarea
              id="capture-description"
              value={description}
              onChange={(event) =>
                setDescription(event.target.value)
              }
              placeholder="Add any useful details..."
              rows={3}
              maxLength={500}
              className="w-full resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
            />
          </div>

          {error && (
            <p
              id="capture-error"
              role="alert"
              className="text-sm text-red-600"
            >
              {error}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-xl bg-indigo px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 motion-reduce:transition-none"
            >
              <Plus size={18} aria-hidden="true" />
              Capture item
            </button>
          </div>
        </div>
      </form>

      {/* Captured items */}
      <div>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-ink">
              Inbox
            </h2>

            <p className="mt-1 text-sm text-muted">
              Items waiting to be organised.
            </p>
          </div>

          <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
            {captures.length}{" "}
            {captures.length === 1 ? "item" : "items"}
          </span>
        </div>

        {captures.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-slate-50 text-slate-400">
              <Inbox size={27} aria-hidden="true" />
            </div>

            <h3 className="font-semibold text-ink">
              Your inbox is empty
            </h3>

            <p className="mt-2 text-sm text-muted">
              Capture an idea or task above. You can
              organise it whenever you're ready.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {captures.map((capture) => (
              <article
                key={capture.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold text-ink">
                      {capture.title}
                    </h3>

                    {capture.description && (
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted">
                        {capture.description}
                      </p>
                    )}

                    <p className="mt-2 text-xs text-slate-400">
                      Captured{" "}
                      {new Date(capture.createdAt).toLocaleDateString()}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleConvertToTask(capture)}
                      className="inline-flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 transition hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                    >
                      <CheckCircle2
                        size={16}
                        aria-hidden="true"
                      />
                      Add to tasks
                      <ArrowRight
                        size={14}
                        aria-hidden="true"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(capture.id)}
                      aria-label={`Delete ${capture.title}`}
                      title="Delete capture"
                      className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
