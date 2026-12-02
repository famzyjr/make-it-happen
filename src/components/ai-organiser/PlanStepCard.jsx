
import { Check, Clock3 } from "lucide-react";

export default function PlanStepCard({ step, index, onToggle }) {
  return (
    <article
      className={`rounded-2xl border p-4 transition-colors motion-reduce:transition-none ${
        step.selected
          ? "border-brand-500 bg-brand-60050/50"
          : "border-gray-200 bg-white"
      }`}
    >
      <div className="flex items-start gap-3">
        <input
          id={`plan-step-${step.id}`}
          type="checkbox"
          checked={step.selected}
          onChange={() => onToggle(step.id)}
          className="mt-1 size-5 cursor-pointer rounded border-gray-300 accent-brand-600600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600600"
        />

        <div className="min-w-0 flex-1">
          <label
            htmlFor={`plan-step-${step.id}`}
            className="cursor-pointer font-semibold text-gray-900"
          >
            <span className="mr-2 text-sm text-brand-600600">
              Step {index + 1}
            </span>
            {step.title}
          </label>

          <p className="mt-2 text-sm leading-6 text-gray-500">
            {step.description}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-white px-3 py-1 text-xs text-gray-600">
              {step.category}
            </span>

            <span className="rounded-full bg-white px-3 py-1 text-xs text-gray-600">
              {step.priority} priority
            </span>

            <span className="flex items-center gap-1 text-xs text-gray-500">
              <Clock3 size={13} aria-hidden="true" />
              {step.estimatedMinutes === "custom"
                ? "Custom duration"
                : Number(step.estimatedMinutes) >= 60
                  ? `${Number(step.estimatedMinutes) / 60} hour${Number(step.estimatedMinutes) > 60 ? "s" : ""}`
                  : `${step.estimatedMinutes} minutes`}
            </span>
          </div>
        </div>

        {step.selected && (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-600600 text-white">
            <Check size={14} aria-hidden="true" />
          </span>
        )}
      </div>
    </article>
  );
}
