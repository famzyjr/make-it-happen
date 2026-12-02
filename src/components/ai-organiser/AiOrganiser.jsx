
import { useState } from "react";
import { Sparkles, Lightbulb, CheckCircle2 } from "lucide-react";
import { useTasks } from "../../context/TaskContext";
import { generatePlan } from "../../services/mockAIService";
import GoalInput from "./GoalInput";
import PlanPreview from "./PlanPreview";

export default function AIOrganiser() {
  const { addTask } = useTasks();

  const [plan, setPlan] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [message, setMessage] = useState("");

  function handleGenerate(goal) {
    setIsGenerating(true);
    setMessage("");
    setPlan(null);

    // Simulates the time an AI service might take to respond.
    window.setTimeout(() => {
      const generatedPlan = generatePlan(goal);
      setPlan(generatedPlan);
      setIsGenerating(false);
    }, 700);
  }

  function handleToggleStep(stepId) {
    setPlan((currentPlan) => ({
      ...currentPlan,
      steps: currentPlan.steps.map((step) =>
        step.id === stepId
          ? { ...step, selected: !step.selected }
          : step
      ),
    }));
  }

  function handleAddSelected() {
    if (!plan) return;

    const selectedSteps = plan.steps.filter((step) => step.selected);

    if (selectedSteps.length === 0) return;

    selectedSteps.forEach((step) => {
      addTask({
        title: step.title,
        description: step.description,
        category: step.category,
        priority: step.priority,
        dueDate: "",
        estimatedMinutes: step.estimatedMinutes,
      });
    });

    setMessage(
      `${selectedSteps.length} tasks added successfully to My Tasks.`
    );

    setPlan(null);
  }

  return (
    <div className="space-y-8">
      <header>
        <div className="flex items-center gap-2 text-brand-700">
          <Sparkles size={20} aria-hidden="true" />
          <span className="text-sm font-semibold">AI POWERED PLANNING</span>
        </div>

        <h1 className="mt-2 text-2xl font-bold text-gray-900 sm:text-3xl">
          AI Organiser
        </h1>

        <p className="mt-2 max-w-2xl text-sm leading-6 text-gray-500">
          Turn your goals, ideas and responsibilities into clear actions.
          You decide what gets added to your task list.
        </p>
      </header>

      <GoalInput
        onGenerate={handleGenerate}
        isGenerating={isGenerating}
      />

      {isGenerating && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-brand-600100 bg-brand-60050 p-5"
        >
          <div className="flex items-center gap-3">
            <Sparkles className="animate-pulse text-indigo" size={22} />
            <div>
              <p className="font-semibold text-">
                Organising your goal...
              </p>
              <p className="mt-1 text-sm text-indigo">
                Preparing suggested actions for you.
              </p>
            </div>
          </div>
        </div>
      )}

      {message && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-3 rounded-2xl border border-green-200 bg-green-50 p-4 text-green-800"
        >
          <CheckCircle2 size={20} aria-hidden="true" />
          <p className="text-sm font-medium">{message}</p>
        </div>
      )}

      {plan && (
        <PlanPreview
          plan={plan}
          onToggleStep={handleToggleStep}
          onAddSelected={handleAddSelected}
        />
      )}

      {!plan && !isGenerating && !message && (
        <section className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 sm:p-8">
          <div className="mx-auto flex max-w-md flex-col items-center text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-brand-60050 text-indigo">
              <Lightbulb size={26} aria-hidden="true" />
            </div>

            <h2 className="mt-4 font-semibold text-gray-900">
              Your next big thing starts here
            </h2>

            <p className="mt-2 text-sm leading-6 text-gray-500">
              Describe a goal above and your organiser will help turn it
              into smaller actions you can start working on.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
