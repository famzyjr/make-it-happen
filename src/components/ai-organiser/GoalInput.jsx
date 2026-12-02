
import { useState } from "react";
import { Sparkles, ArrowRight } from "lucide-react";

const suggestions = [
  "Help me prepare for my exam in 7 days",
  "Break my project into manageable tasks",
  "Help me organise my weekly responsibilities",
];

export default function GoalInput({ onGenerate, isGenerating }) {
  const [goal, setGoal] = useState("");

  function handleSubmit(event) {
    event.preventDefault();

    if (!goal.trim()) return;

    onGenerate(goal.trim());
  }

  return (
    <section className="rounded-3xl bg-brand-700  from-brand-600700 via-brand-600600 to-brand-500  p-6 text-white shadow-lg sm:p-8">
      <div className="flex items-center gap-2 text-brand-600100">
        <Sparkles size={18} aria-hidden="true" />
        <span className="text-sm font-semibold">YOUR AI ORGANISER</span>
      </div>

      <h2 className="mt-4 max-w-2xl text-2xl font-bold sm:text-3xl">
        What do you want to make happen?
      </h2>

      <p className="mt-2 max-w-xl text-sm leading-6 text-brand-600100">
        Tell us what you're trying to accomplish. We'll help you turn it into
        clear, manageable actions.
      </p>

      <form onSubmit={handleSubmit} className="mt-6">
        <label htmlFor="ai-goal" className="sr-only">
          Describe what you want to accomplish
        </label>

        <textarea
          id="ai-goal"
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          placeholder="e.g. I want to prepare for my BCH 205 examination in 7 days..."
          rows={4}
          maxLength={500}
          required
          className="w-full resize-y rounded-2xl border border-white/20 bg-white/10 p-4 text-sm text-white outline-none placeholder:text-brand-600100/70 focus-visible:ring-2 focus-visible:ring-white"
        />

        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-brand-600100">
            {goal.length}/500 characters
          </span>

          <button
            type="submit"
            disabled={!goal.trim() || isGenerating}
            className="inline-flex items-center text-brand-500 justify-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-brand-600700 transition hover:bg-brand-60050 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
          >
            {isGenerating ? "Organising..." : "Organise my goal"}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      </form>

      <div className="mt-6">
        <p className="mb-3 text-xs font-medium text-brand-600100">
          NEED SOME INSPIRATION?
        </p>

        <div className="flex flex-wrap gap-2">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => setGoal(suggestion)}
              className="rounded-full border border-white/20 bg-white/10 px-3 py-2 text-left text-xs text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
