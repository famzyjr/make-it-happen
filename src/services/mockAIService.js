
function createSteps(goal) {
  const normalizedGoal = goal.toLowerCase();

  if (
    normalizedGoal.includes("exam") ||
    normalizedGoal.includes("study") ||
    normalizedGoal.includes("bch")
  ) {
    return [
      {
        title: "Gather your study materials",
        description: "Collect lecture notes, slides and relevant textbooks.",
        category: "Education",
        priority: "High",
        estimatedMinutes: "30",
      },
      {
        title: "Break down the topics",
        description: "List the topics you need to understand and revise.",
        category: "Education",
        priority: "High",
        estimatedMinutes: "30",
      },
      {
        title: "Study the first set of topics",
        description: "Focus on understanding the most important concepts.",
        category: "Education",
        priority: "High",
        estimatedMinutes: "60",
      },
      {
        title: "Practise questions",
        description: "Answer practice and past examination questions.",
        category: "Education",
        priority: "Medium",
        estimatedMinutes: "60",
      },
      {
        title: "Review difficult areas",
        description: "Revisit topics you found challenging.",
        category: "Education",
        priority: "Medium",
        estimatedMinutes: "30",
      },
    ];
  }

  if (
    normalizedGoal.includes("project") ||
    normalizedGoal.includes("website") ||
    normalizedGoal.includes("app")
  ) {
    return [
      {
        title: "Define the project requirements",
        description: "Write down the main objectives and expected outcome.",
        category: "Project",
        priority: "High",
        estimatedMinutes: "30",
      },
      {
        title: "Break the project into smaller tasks",
        description: "Identify the individual features and deliverables.",
        category: "Project",
        priority: "High",
        estimatedMinutes: "30",
      },
      {
        title: "Prepare the project resources",
        description: "Gather the tools, references and materials required.",
        category: "Project",
        priority: "Medium",
        estimatedMinutes: "30",
      },
      {
        title: "Work on the first milestone",
        description: "Start implementing the most important part.",
        category: "Project",
        priority: "High",
        estimatedMinutes: "120",
      },
      {
        title: "Review your progress",
        description: "Check what is complete and identify what remains.",
        category: "Project",
        priority: "Medium",
        estimatedMinutes: "30",
      },
    ];
  }

  return [
    {
      title: "Clarify the desired outcome",
      description: "Write down what success looks like for this goal.",
      category: "Personal",
      priority: "High",
      estimatedMinutes: "15",
    },
    {
      title: "Gather what you need",
      description: "Identify the resources, information and tools required.",
      category: "Personal",
      priority: "Medium",
      estimatedMinutes: "30",
    },
    {
      title: "Complete the first action",
      description: "Start with the easiest useful step.",
      category: "Personal",
      priority: "High",
      estimatedMinutes: "30",
    },
    {
      title: "Review your progress",
      description: "Check what you have achieved and what comes next.",
      category: "Personal",
      priority: "Medium",
      estimatedMinutes: "15",
    },
  ];
}

export function generatePlan(goal) {
  const steps = createSteps(goal);

  return {
    goal,
    summary: `Here is a suggested action plan to help you accomplish: ${goal}`,
    steps: steps.map((step, index) => ({
      ...step,
      id: `generated-${index + 1}`,
      selected: true,
    })),
  };
}
