
import { useState } from "react";
import { Clock3, Send, Sparkles } from "lucide-react";

import { useSchedule } from "../../context/ScheduleContext";

function getDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getDateFromText(text) {
  const date = new Date();

  if (/\btomorrow\b/i.test(text)) {
    date.setDate(date.getDate() + 1);
    return getDateKey(date);
  }

  if (/\btoday\b/i.test(text)) {
    return getDateKey(date);
  }

  return null;
}

function getTimeFromText(text) {
  const twelveHourMatch = text.match(
    /\b(?:at\s*)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/i
  );

  if (twelveHourMatch) {
    let hours = Number(twelveHourMatch[1]);
    const minutes = Number(twelveHourMatch[2] || 0);
    const period = twelveHourMatch[3].toLowerCase();

    if (hours < 1 || hours > 12) return null;

    if (period === "pm" && hours !== 12) hours += 12;
    if (period === "am" && hours === 12) hours = 0;

    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  }

  const twentyFourHourMatch = text.match(
    /\b(?:at\s*)?([01]?\d|2[0-3]):([0-5]\d)\b/
  );

  if (twentyFourHourMatch) {
    return `${String(Number(twentyFourHourMatch[1])).padStart(2, "0")}:${twentyFourHourMatch[2]}`;
  }

  return null;
}

function getMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function addMinutesToTime(time, duration) {
  const totalMinutes = getMinutes(time) + duration;

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function formatTimeLabel(time) {
  const [hours, minutes] = time.split(":").map(Number);

  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(2000, 0, 1, hours, minutes));
}

function createMessage(role, content) {
  return {
    id: crypto.randomUUID(),
    role,
    content,
  };
}

export default function AIOrganiser({ onEventAdded }) {
  const { scheduleBlocks, addScheduleBlock } = useSchedule();

  const [assistantMessage, setAssistantMessage] = useState("");

  const [messages, setMessages] = useState([
    {
      id: "welcome",
      role: "assistant",
      content:
        "Hi! Tell me what you would like to schedule. I can help you organise your time.",
    },
  ]);

  const [pendingRequest, setPendingRequest] = useState(null);
  const [pendingEvent, setPendingEvent] = useState(null);

  function reply(content) {
    setMessages((current) => [
      ...current,
      createMessage("assistant", content),
    ]);
  }

  function handleAssistantSubmit(event) {
    event.preventDefault();

    const userText = assistantMessage.trim();

    if (!userText) return;

    setMessages((current) => [
      ...current,
      createMessage("user", userText),
    ]);

    setAssistantMessage("");

    if (pendingEvent) {
      reply("Please confirm or cancel the proposed event before starting another scheduling request.");
      return;
    }

    let request = pendingRequest;

    // Start a new scheduling request
    if (!request) {
      const isLunchRequest = /\b(lunch|break)\b/i.test(userText);

      if (!isLunchRequest) {
        reply(
          "I'm currently set up to schedule lunch breaks. Try saying: Add a lunch break tomorrow."
        );
        return;
      }

      request = {
        title: "Lunch break",
        durationMinutes: 60,
        date: getDateFromText(userText),
      };
    }

    // Find the requested date
    const requestedDate =
      request.date || getDateFromText(userText);

    if (!requestedDate) {
      setPendingRequest(request);

      reply(
        "What day should I schedule your lunch break? You can say today or tomorrow."
      );
      return;
    }

    // Find the requested time
    const startTime =
      getTimeFromText(userText) || request.startTime;

    if (!startTime) {
      setPendingRequest({
        ...request,
        date: requestedDate,
      });

      reply(
        "What time would you like your lunch break? For example, 12 PM or 1:30 PM."
      );
      return;
    }

    const endTime = addMinutesToTime(
      startTime,
      request.durationMinutes
    );

    // Calendar currently displays 8 AM to 8 PM
    if (
      getMinutes(startTime) < 480 ||
      getMinutes(endTime) > 1200
    ) {
      setPendingRequest({
        ...request,
        date: requestedDate,
      });

      reply(
        "Please choose a time between 8 AM and 7 PM so the full lunch break fits on your calendar."
      );
      return;
    }

    // Check for overlapping events
    const conflict = scheduleBlocks.find((block) => {
      if (block.date !== requestedDate) return false;

      const existingStart = getMinutes(
        block.startTime || "09:00"
      );

      const existingEnd = getMinutes(
        block.endTime || "10:00"
      );

      return (
        getMinutes(startTime) < existingEnd &&
        getMinutes(endTime) > existingStart
      );
    });

    if (conflict) {
      setPendingRequest({
        ...request,
        date: requestedDate,
      });

      reply(
        `That time conflicts with "${conflict.title}" (${formatTimeLabel(conflict.startTime)} – ${formatTimeLabel(conflict.endTime)}). What other time would work for you?`
      );

      return;
    }

    // Prepare the event for confirmation
    setPendingRequest(null);

    setPendingEvent({
      title: request.title,
      date: requestedDate,
      startTime,
      endTime,
      category: "Personal",
    });

    reply(
      "I've prepared your lunch break. Review the details below before adding it to your calendar."
    );
  }

  function confirmSchedule() {
    if (!pendingEvent) return;

    // Check again before saving in case the calendar changed
    const conflict = scheduleBlocks.find((block) => {
      if (block.date !== pendingEvent.date) return false;

      return (
        getMinutes(pendingEvent.startTime) <
          getMinutes(block.endTime || "10:00") &&
        getMinutes(pendingEvent.endTime) >
          getMinutes(block.startTime || "09:00")
      );
    });

    if (conflict) {
      setPendingEvent(null);
      setPendingRequest({
        title: "Lunch break",
        date: pendingEvent.date,
        durationMinutes: 60,
      });

      reply(
        `This time now conflicts with "${conflict.title}". Please choose another time.`
      );

      return;
    }

    addScheduleBlock({
      ...pendingEvent,
      source: "AI Organiser",
    });

    const addedDate = pendingEvent.date;

    setPendingEvent(null);
    setPendingRequest(null);

    onEventAdded?.(addedDate);

    reply(
      "Your lunch break has been added to your calendar successfully!"
    );
  }

  function cancelSchedule() {
    setPendingEvent(null);
    setPendingRequest(null);

    reply(
      "No problem. I haven't added anything to your calendar."
    );
  }

  return (
    <aside className="flex min-h-[560px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

      {/* AI HEADER */}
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

        <span
          className="ml-auto size-2 shrink-0 rounded-full bg-emerald-500"
          aria-label="Prototype available"
        />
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

        {/* EVENT PROPOSAL */}
        {pendingEvent && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-sm font-semibold text-emerald-950">
              Proposed schedule
            </p>

            <p className="mt-3 font-semibold text-slate-900">
              {pendingEvent.title}
            </p>

            <p className="mt-1 text-xs text-slate-600">
              {new Date(
                `${pendingEvent.date}T00:00:00`
              ).toLocaleDateString("en", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </p>

            <p className="mt-1 text-xs text-slate-600">
              {formatTimeLabel(pendingEvent.startTime)} –{" "}
              {formatTimeLabel(pendingEvent.endTime)}
            </p>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={confirmSchedule}
                className="flex-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                Confirm
              </button>

              <button
                type="button"
                onClick={cancelSchedule}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* QUICK SUGGESTIONS */}
        {messages.length === 1 && !pendingEvent && (
          <div className="mt-2 space-y-2">
            {[
              "Add a lunch break tomorrow",
              "Add a lunch break today",
            ].map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => setAssistantMessage(suggestion)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-left text-xs font-medium text-slate-600 hover:border-emerald-300 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* MESSAGE INPUT */}
      <form
        onSubmit={handleAssistantSubmit}
        className="border-t border-slate-100 bg-slate-50/50 p-4"
      >
        <label
          htmlFor="planner-assistant"
          className="sr-only"
        >
          Tell the AI Organiser what you need to plan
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
            className="min-w-0 flex-1 bg-transparent px-2 text-sm text-slate-800 outline-none placeholder:text-slate-400"
          />

          <button
            type="submit"
            aria-label="Send planning request"
            disabled={!assistantMessage.trim()}
            className="rounded-lg bg-emerald-700 p-2.5 text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send size={17} aria-hidden="true" />
          </button>
        </div>

        <p className="mt-2 text-center text-[10px] text-slate-400">
          AI scheduling prototype · Real AI integration comes later
        </p>
      </form>
    </aside>
  );
}
