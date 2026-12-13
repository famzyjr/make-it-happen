
import { useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Send,
  Sparkles,
} from "lucide-react";

import { generateScheduleProposal } from "../../services/aiService";
import { useSchedule } from "../../context/ScheduleContext";
import { useAuth } from "../../context/AuthContext";

const WELCOME_MESSAGE = {
  id: "welcome",
  role: "assistant",
  content:
    "Hi! Tell me what you want to accomplish, and I'll create a schedule proposal using your tasks and existing calendar commitments.",
};

function getStorageKey(userId) {
  return `make-it-happen-ai-chat-${userId}`;
}

function loadConversation(userId) {
  if (!userId) {
    return {
      messages: [WELCOME_MESSAGE],
      proposal: null,
      isApproved: false,
    };
  }

  try {
    const saved = localStorage.getItem(getStorageKey(userId));

    if (!saved) {
      return {
        messages: [WELCOME_MESSAGE],
        proposal: null,
        isApproved: false,
      };
    }

    const parsed = JSON.parse(saved);

    return {
      messages: Array.isArray(parsed.messages) && parsed.messages.length
        ? parsed.messages
        : [WELCOME_MESSAGE],
      proposal: parsed.proposal || null,
      isApproved: Boolean(parsed.isApproved),
    };
  } catch (error) {
    console.error("Unable to restore AI conversation:", error);

    return {
      messages: [WELCOME_MESSAGE],
      proposal: null,
      isApproved: false,
    };
  }
}

function createMessage(role, content) {
  return {
    id: crypto.randomUUID(),
    role,
    content,
  };
}

function formatDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);

  return new Date(year, month - 1, day).toLocaleDateString(
    undefined,
    {
      weekday: "long",
      day: "numeric",
      month: "long",
    }
  );
}

function formatTime(time) {
  const [hours, minutes] = time.split(":").map(Number);

  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(2000, 0, 1, hours, minutes));
}

function getErrorMessage(error) {
  if (error.status === 401) {
    return "Your session may have expired. Please sign in again.";
  }

  if (error.status === 429) {
    return "You've reached the AI suggestion limit. Please wait before trying again.";
  }

  if (error.status === 503) {
    return (
      error.message ||
      "The AI service is temporarily unavailable. Please try again later."
    );
  }

  if (error.status === 504) {
    return "The AI request took too long. Your goal is still available; please try again.";
  }

  return error.message || "Something went wrong. Please try again.";
}

export default function AIOrganiser() {
  const { user } = useAuth();
  const { addScheduleBlocks } = useSchedule();

  const userId = user?.id;

  // Restore this user's conversation when the component mounts.
  const [initialConversation] = useState(() =>
    loadConversation(userId)
  );

  const [assistantMessage, setAssistantMessage] = useState("");
  const [messages, setMessages] = useState(
    initialConversation.messages
  );
  const [proposal, setProposal] = useState(
    initialConversation.proposal
  );
  const [isApproved, setIsApproved] = useState(
    initialConversation.isApproved
  );

  const [loading, setLoading] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // Automatically persist conversation changes.
  useEffect(() => {
    if (!userId) return;

    try {
      localStorage.setItem(
        getStorageKey(userId),
        JSON.stringify({
          messages,
          proposal,
          isApproved,
        })
      );
    } catch (error) {
      console.error("Unable to save AI conversation:", error);
      setErrorMessage(
        "Your conversation could not be saved locally. Check your browser storage."
      );
    }
  }, [userId, messages, proposal, isApproved]);

  function addMessage(role, content) {
    setMessages((current) => [
      ...current,
      createMessage(role, content),
    ]);
  }

  async function handleSubmit(event) {
    event.preventDefault();

    const goal = assistantMessage.trim();

    if (!goal || loading || isApproving) return;

    addMessage("user", goal);
    setAssistantMessage("");
    setProposal(null);
    setIsApproved(false);
    setErrorMessage("");
    setLoading(true);

    try {
      const result = await generateScheduleProposal({
        goal,
        planningDays: 5,
      });

      setProposal(result);

      if (result.items?.length) {
        addMessage(
          "assistant",
          `I've prepared ${result.items.length} suggested calendar event${result.items.length === 1 ? "" : "s"}. Review the proposal below. Nothing has been saved yet.`
        );
      } else {
        addMessage(
          "assistant",
          "I couldn't find any suitable calendar events for that request. Try describing your goal in more detail."
        );
      }
    } catch (error) {
      const message = getErrorMessage(error);

      setErrorMessage(message);
      addMessage("assistant", message);
    } finally {
      setLoading(false);
    }
  }

  async function handleApprove() {
    if (
      !proposal?.items?.length ||
      isApproving ||
      isApproved
    ) {
      return;
    }

    setIsApproving(true);
    setErrorMessage("");

    try {
      const savedBlocks = await addScheduleBlocks(proposal.items);

      if (!savedBlocks) {
        setErrorMessage(
          "Unable to save your proposed schedule. Please check your connection and try again."
        );
        return;
      }

      setIsApproved(true);

      addMessage(
        "assistant",
        `Your schedule has been saved successfully! ${savedBlocks.length} event${savedBlocks.length === 1 ? " is" : "s are"} now in your calendar.`
      );
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setIsApproving(false);
    }
  }

  return (
    <aside className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-white shadow-none">

      {/* HEADER */}
      <div className="flex items-center gap-3 border-b border-slate-100 bg-emerald-50/50 p-5">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white">
          <Sparkles size={21} aria-hidden="true" />
        </div>

        <div className="min-w-0">
          <h2 className="font-semibold text-slate-900">
            AI Organiser
          </h2>

          <p className="text-xs text-slate-500">
            Your personal planning assistant
          </p>
        </div>

        <span className="ml-auto flex items-center gap-1.5 text-xs text-emerald-700">
          <span
            className="size-2 rounded-full bg-emerald-500"
            aria-hidden="true"
          />
          AI powered
        </span>
      </div>

      {/* CONVERSATION */}
      <div
        className="flex flex-1 flex-col gap-4 overflow-y-auto p-5"
        role="log"
        aria-label="AI Organiser conversation"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {messages.map((message) => (
          <div
            key={message.id}
            className={`flex ${
              message.role === "user"
                ? "justify-end"
                : "justify-start"
            }`}
          >
            <div
              className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-6 ${
                message.role === "user"
                  ? "rounded-br-md bg-emerald-700 text-white"
                  : "rounded-bl-md bg-slate-100 text-slate-700"
              }`}
            >
              {message.role === "assistant" && (
                <div className="mb-2 flex items-center gap-2 text-emerald-700">
                  <Sparkles size={14} aria-hidden="true" />
                  <span className="text-xs font-semibold">
                    AI Organiser
                  </span>
                </div>
              )}

              <p>{message.content}</p>
            </div>
          </div>
        ))}

        {/* AI LOADING */}
        {loading && (
          <div
            className="flex items-center gap-2 text-sm text-slate-500"
            role="status"
            aria-live="polite"
          >
            <LoaderCircle
              size={17}
              className="animate-spin text-emerald-700"
              aria-hidden="true"
            />
            Gemini is organising your schedule...
          </div>
        )}

        {/* APPROVAL LOADING */}
        {isApproving && (
          <div
            className="flex items-center gap-2 text-sm text-slate-500"
            role="status"
            aria-live="polite"
          >
            <LoaderCircle
              size={17}
              className="animate-spin text-emerald-700"
              aria-hidden="true"
            />
            Saving your proposed events...
          </div>
        )}

        {/* ERROR DETAILS */}
        {errorMessage && (
          <div
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            role="alert"
          >
            <AlertCircle
              size={17}
              className="mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <p>{errorMessage}</p>
          </div>
        )}

        {/* RESTORED OR NEW PROPOSAL */}
        {proposal && proposal.items?.length > 0 && (
          <section
            className="space-y-3"
            aria-label="AI generated schedule proposal"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Proposed schedule
              </h3>

              <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-800">
                {proposal.items.length} events
              </span>
            </div>

            {proposal.items.map((item, index) => (
              <article
                key={`${item.date}-${item.start_time}-${index}`}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <div className="flex items-start gap-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                    <CalendarDays size={17} aria-hidden="true" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-semibold text-slate-900">
                      {item.title}
                    </h4>

                    <p className="mt-1 text-xs text-slate-500">
                      {formatDate(item.date)}
                    </p>

                    <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                      <Clock3 size={13} aria-hidden="true" />
                      {formatTime(item.start_time)} –{" "}
                      {formatTime(item.end_time)}
                    </p>

                    <span className="mt-2 inline-block rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">
                      {item.category}
                    </span>
                  </div>
                </div>
              </article>
            ))}

            {proposal.warnings?.length > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs font-semibold text-amber-900">
                  Scheduling warnings
                </p>

                {proposal.warnings.map((warning, index) => (
                  <p
                    key={index}
                    className="text-xs leading-5 text-amber-800"
                  >
                    {warning}
                  </p>
                ))}
              </div>
            )}

            <p className="text-xs leading-5 text-slate-500">
              {isApproved
                ? "These events have been saved to your calendar."
                : "Review the proposed events before adding them to your calendar."}
            </p>

            <button
              type="button"
              onClick={handleApprove}
              disabled={isApproving || isApproved}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isApproving ? (
                <>
                  <LoaderCircle
                    size={17}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                  Saving schedule...
                </>
              ) : isApproved ? (
                <>
                  <CheckCircle2 size={17} aria-hidden="true" />
                  Schedule saved
                </>
              ) : (
                <>
                  <CalendarDays size={17} aria-hidden="true" />
                  Approve schedule
                </>
              )}
            </button>
          </section>
        )}
      </div>

      {/* INPUT */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-100 bg-slate-50/50 p-4"
      >
        <label
          htmlFor="planner-assistant"
          className="sr-only"
        >
          Tell the AI Organiser what you want to plan
        </label>

        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-100">
          <input
            id="planner-assistant"
            type="text"
            value={assistantMessage}
            onChange={(event) =>
              setAssistantMessage(event.target.value)
            }
            placeholder="What would you like to plan?"
            maxLength={2000}
            disabled={loading || isApproving}
            className="min-w-0 flex-1 bg-transparent px-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 disabled:opacity-60"
          />

          <button
            type="submit"
            aria-label="Send planning request"
            disabled={
              !assistantMessage.trim() ||
              loading ||
              isApproving
            }
            className="rounded-lg bg-emerald-700 p-2.5 text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? (
              <LoaderCircle
                size={17}
                className="animate-spin"
                aria-hidden="true"
              />
            ) : (
              <Send size={17} aria-hidden="true" />
            )}
          </button>
        </div>

        <p className="mt-2 text-center text-[10px] text-slate-400">
          Powered by Gemini · Review AI suggestions before saving
        </p>
      </form>
    </aside>
  );
}
