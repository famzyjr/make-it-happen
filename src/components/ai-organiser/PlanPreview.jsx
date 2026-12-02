
import { CheckCheck, ListChecks, Plus } from "lucide-react";
import PlanStepCard from "./PlanStepCard";

export default function PlanPreview({
  plan,
  onToggleStep,
  onAddSelected,
}) {
  const selectedCount = plan.steps.filter((step) => step.selected).length;

  return (
    <section className="space-y-5" aria-labelledby="generated-plan-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-brand-700">
            <ListChecks size={19} aria-hidden="true" />
            <span className="text-sm font-semibold">YOUR ACTION PLAN</span>
          </div>

          <h2
            id="generated-plan-heading"
            className="mt-2 text-xl font-bold text-brand-700"
          >
            Your goal, organised.
          </h2>

          <p className="mt-2 text-sm leading-6 text-gray-500">
            {plan.summary}
          </p>
        </div>

        <span className="w-fit rounded-full bg-brand-700 px-3 py-2 text-xs font-semibold text-brand-700">
          {plan.steps.length} suggested steps
        </span>
      </div>

      <div className="space-y-3">
        {plan.steps.map((step, index) => (
          <PlanStepCard
            key={step.id}
            step={step}
            index={index}
            onToggle={onToggleStep}
          />
        ))}
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold text-shadow-brand-700">
            {selectedCount} steps selected
          </p>
          <p className="mt-1 text-xs text-brand-700">
            You can change your selection before adding them.
          </p>
        </div>

        <button
          type="button"
          onClick={onAddSelected}
          disabled={selectedCount === 0}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-600700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus size={17} aria-hidden="true" />
          Add selected to My Tasks
        </button>
      </div>
    </section>
  );
}
