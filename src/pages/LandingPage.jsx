import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock3,
  Command,
  FileText,
  Menu,
  Sparkles,
  Target,
  CalendarDays,
  BrainCircuit,
  ListChecks,
  Zap,
  X,
  Play,
} from "lucide-react";

const features = [
  {
    icon: BrainCircuit,
    title: "AI task organisation",
    description:
      "Turn overwhelming goals into clear, manageable steps with an AI assistant that helps you know where to begin.",
    color: "bg-violet-100 text-violet-600",
  },
  {
    icon: ListChecks,
    title: "Smart task management",
    description:
      "Keep your responsibilities organised, set priorities, track deadlines and celebrate completed work.",
    color: "bg-emerald-100 text-emerald-600",
  },
  {
    icon: CalendarDays,
    title: "Plan your time",
    description:
      "Build realistic schedules around your availability and stay ahead of important deadlines.",
    color: "bg-orange-100 text-orange-600",
  },
  {
    icon: FileText,
    title: "Capture everything",
    description:
      "Save ideas, instructions and information in one place. Turn useful captures into actionable tasks.",
    color: "bg-blue-100 text-blue-600",
  },
  {
    icon: Target,
    title: "Track your progress",
    description:
      "See how far you've come, monitor your goals and build momentum through small wins.",
    color: "bg-pink-100 text-pink-600",
  },
  {
    icon: Zap,
    title: "Find your next step",
    description:
      "Get helpful recommendations based on your priorities, deadlines and unfinished activities.",
    color: "bg-amber-100 text-amber-600",
  },
];

const steps = [
  {
    number: "01",
    title: "Capture your thoughts",
    description:
      "Write down an idea, goal, responsibility or instruction. Don't worry about organising it yet.",
  },
  {
    number: "02",
    title: "Let AI organise it",
    description:
      "Get suggested tasks, smaller steps and a practical plan that you can review and edit.",
  },
  {
    number: "03",
    title: "Make it happen",
    description:
      "Follow your plan, track your progress and focus on the next meaningful action.",
  },
];

function SectionHeading({ eyebrow, title, description }) {
  return (
    <div className="mx-auto mb-12 max-w-2xl text-center">
      <span className="mb-4 inline-flex rounded-full bg-brand-50 px-4 py-2 text-xs font-bold uppercase tracking-wider text-brand-700">
        {eyebrow}
      </span>
      <h2 className="font-heading text-3xl font-bold tracking-tight text-ink sm:text-4xl lg:text-5xl">
        {title}
      </h2>
      <p className="mt-4 text-base leading-7 text-muted sm:text-lg">
        {description}
      </p>
    </div>
  );
}

function DashboardPreview() {
  const tasks = [
    { name: "Review BCH 205 topics", time: "09:00 AM", done: true },
    { name: "Complete assignment", time: "11:30 AM", done: false },
    { name: "Prepare for group meeting", time: "02:00 PM", done: false },
  ];

  return (
    <div className="relative mx-auto w-full max-w-2xl">
      <div className="absolute -inset-5 rounded-[2rem] bg-brand-100/70 blur-3xl" />

      <div className="relative overflow-hidden rounded-2xl border border-white bg-white p-4 shadow-2xl shadow-slate-900/10 sm:p-6">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
              <Command size={19} />
            </div>
            <div>
              <p className="font-heading text-sm font-bold text-ink">
                Make It Happen
              </p>
              <p className="text-xs text-muted">Your workspace</p>
            </div>
          </div>
          <div className="rounded-full bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700">
            Today
          </div>
        </div>

        <div className="mb-5 rounded-2xl bg-gradient-to-br from-brand-100 via-emerald-50 to-white p-5 sm:p-6">
          <div className="flex items-center gap-2 text-brand-700">
            <Sparkles size={17} />
            <span className="text-xs font-bold uppercase tracking-wider">
              Your daily overview
            </span>
          </div>
          <h3 className="mt-3 font-heading text-2xl font-bold text-ink">
            Good morning, Alex!
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Small steps make big things happen.
          </p>

          <div className="mt-5 flex flex-wrap gap-5">
            <div>
              <p className="font-heading text-2xl font-bold text-ink">06</p>
              <p className="text-xs text-muted">Total tasks</p>
            </div>
            <div>
              <p className="font-heading text-2xl font-bold text-brand-700">
                03
              </p>
              <p className="text-xs text-muted">Completed</p>
            </div>
            <div>
              <p className="font-heading text-2xl font-bold text-ink">60%</p>
              <p className="text-xs text-muted">Progress</p>
            </div>
          </div>
        </div>

        <div className="mb-5 rounded-2xl border border-brand-100 p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles size={17} className="text-brand-600" />
              <h4 className="font-semibold text-ink">Your next best step</h4>
            </div>
            <span className="rounded-full bg-brand-50 px-2 py-1 text-[10px] font-bold text-brand-700">
              AI SUGGESTION
            </span>
          </div>
          <p className="text-sm font-semibold text-ink">
            Start reviewing your examination topics
          </p>
          <p className="mt-1 text-xs leading-5 text-muted">
            This is a priority because your examination is approaching.
          </p>
          <div className="mt-3 flex items-center gap-2 text-xs font-semibold text-brand-700">
            View recommendation <ArrowRight size={14} />
          </div>
        </div>

        <div>
          <div className="mb-3 flex items-center justify-between">
            <h4 className="font-heading font-bold text-ink">Today's tasks</h4>
            <span className="text-xs text-muted">View all</span>
          </div>

          <div className="space-y-3">
            {tasks.map((task) => (
              <div
                key={task.name}
                className="flex items-center gap-3 rounded-xl bg-slate-50 p-3"
              >
                {task.done ? (
                  <CheckCircle2 size={19} className="text-brand-600" />
                ) : (
                  <Circle size={19} className="text-slate-300" />
                )}
                <span
                  className={`flex-1 text-xs font-medium ${
                    task.done ? "text-muted line-through" : "text-ink"
                  }`}
                >
                  {task.name}
                </span>
                <span className="text-[10px] text-muted">{task.time}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="absolute -right-4 top-16 hidden rounded-xl border border-white bg-white p-3 shadow-xl sm:block">
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-emerald-100 p-2 text-emerald-600">
            <Check size={16} />
          </div>
          <div>
            <p className="text-xs font-bold text-ink">Goal progress</p>
            <p className="text-[10px] text-muted">You're moving forward!</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);

  const closeMenu = () => setMenuOpen(false);

  return (
    <main className="overflow-hidden bg-white text-ink">
      {/* Navigation */}
      <header className="sticky top-0 z-50 border-b border-slate-100 bg-white/90 backdrop-blur-xl">
        <nav className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8 lg:px-10">
          <a href="#" className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500 text-white">
              <Command size={22} />
            </div>
            <span className="font-heading text-xl font-extrabold tracking-tight">
              Make It <span className="text-brand-600">Happen.</span>
            </span>
          </a>

          <div className="hidden items-center gap-8 md:flex">
            <a
              href="#features"
              className="text-sm font-medium text-slate-600 hover:text-brand-600"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="text-sm font-medium text-slate-600 hover:text-brand-600"
            >
              How it works
            </a>
            <a
              href="#about"
              className="text-sm font-medium text-slate-600 hover:text-brand-600"
            >
              About
            </a>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <Link
              to="/login"
              className="rounded-xl px-4 py-2.5 text-sm font-semibold text-ink hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600"
            >
              Log in
            </Link>
            <Link
              to="/register"
              className="flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700"
            >
              Get started <ArrowUpRight size={16} />
            </Link>
          </div>

          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="rounded-xl border border-slate-200 p-2 md:hidden"
            aria-label="Toggle navigation"
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
        </nav>

        {menuOpen && (
          <div className="border-t border-slate-100 bg-white p-5 md:hidden">
            <div className="flex flex-col gap-4">
              {[
                ["Features", "#features"],
                ["How it works", "#how-it-works"],
                ["About", "#about"],
                ["Get started", "#get-started"],
              ].map(([label, href]) => (
                <a
                  key={label}
                  href={href}
                  onClick={closeMenu}
                  className="text-sm font-semibold text-slate-700"
                >
                  {label}
                </a>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* Hero */}
      <section className="relative bg-gradient-to-b from-brand-50/80 via-white to-white px-5 pb-20 pt-20 sm:px-8 sm:pt-28 lg:px-10 lg:pb-28">
        <div className="absolute -left-32 top-20 h-72 w-72 rounded-full bg-emerald-100/40 blur-3xl" />
        <div className="absolute right-0 top-20 h-80 w-80 rounded-full bg-teal-100/30 blur-3xl" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-16 lg:grid-cols-2">
          <div>
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-brand-100 bg-white px-4 py-2 shadow-sm">
              <Sparkles size={15} className="text-brand-600" />
              <span className="text-xs font-semibold text-brand-700">
                Your everyday AI productivity companion
              </span>
            </div>

            <h1 className="max-w-xl font-heading text-5xl font-extrabold leading-[1.12] tracking-tight text-ink sm:text-6xl lg:text-[4.3rem]">
              Less overwhelm.
              <br />
              More <span className="text-brand-600">getting things</span> done.
            </h1>

            <p className="mt-6 max-w-lg text-base leading-8 text-slate-600 sm:text-lg">
              Turn your goals, ideas and everyday responsibilities into simple
              actionable steps. Let Make It Happen help you organise your
              thoughts, plan your time and make progress.
            </p>

            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <a
                href="/register"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-600 px-7 py-4 text-sm font-bold text-white shadow-xl shadow-brand-600/20 transition hover:-translate-y-1 hover:bg-brand-700"
              >
                Start organising <ArrowRight size={18} />
              </a>
              <a
                href="#how-it-works"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-7 py-4 text-sm font-bold text-ink transition hover:border-brand-300 hover:bg-brand-50"
              >
                <Play size={16} /> See how it works
              </a>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-2">
                <CheckCircle2 size={15} className="text-brand-600" />
                Simple to use
              </span>
              <span className="flex items-center gap-2">
                <CheckCircle2 size={15} className="text-brand-600" />
                Organise everything
              </span>
              <span className="flex items-center gap-2">
                <CheckCircle2 size={15} className="text-brand-600" />
                Make steady progress
              </span>
            </div>
          </div>

          <DashboardPreview />
        </div>
      </section>

      {/* Features */}
      <section id="features" className="px-5 py-24 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-7xl">
          <SectionHeading
            eyebrow="Everything in one place"
            title="A simpler way to get things done."
            description="You don't need another complicated productivity system. You need a place that helps you turn intentions into action."
          />

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => {
              const Icon = feature.icon;

              return (
                <article
                  key={feature.title}
                  className="group rounded-2xl border border-slate-100 bg-white p-7 transition duration-300 hover:-translate-y-1 hover:border-brand-200 hover:shadow-xl hover:shadow-slate-900/5"
                >
                  <div
                    className={`mb-6 flex h-12 w-12 items-center justify-center rounded-2xl ${feature.color}`}
                  >
                    <Icon size={23} />
                  </div>
                  <h3 className="font-heading text-lg font-bold text-ink">
                    {feature.title}
                  </h3>
                  <p className="mt-3 text-sm leading-7 text-muted">
                    {feature.description}
                  </p>
                  <div className="mt-5 flex items-center gap-2 text-sm font-semibold text-brand-700 transition group-hover:gap-3">
                    Explore feature <ArrowRight size={15} />
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section
        id="how-it-works"
        className="bg-slate-50 px-5 py-24 sm:px-8 lg:px-10"
      >
        <div className="mx-auto max-w-7xl">
          <SectionHeading
            eyebrow="Simple workflow"
            title="From scattered thoughts to clear action."
            description="Make It Happen gives you a simple process for managing responsibilities and moving closer to your goals."
          />

          <div className="grid gap-6 md:grid-cols-3">
            {steps.map((step, index) => (
              <article
                key={step.number}
                className="relative rounded-2xl border border-slate-100 bg-white p-7 shadow-sm"
              >
                <span className="font-heading text-4xl font-extrabold text-brand-100">
                  {step.number}
                </span>
                <h3 className="mt-5 font-heading text-xl font-bold text-ink">
                  {step.title}
                </h3>
                <p className="mt-3 text-sm leading-7 text-muted">
                  {step.description}
                </p>
                {index !== 2 && (
                  <div className="absolute -right-4 top-12 z-10 hidden h-8 w-8 items-center justify-center rounded-full border border-slate-100 bg-white text-brand-600 shadow-sm md:flex">
                    <ChevronRight size={17} />
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* About */}
      <section id="about" className="px-5 py-24 sm:px-8 lg:px-10">
        <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2">
          <div className="rounded-3xl bg-gradient-to-br from-brand-600 to-emerald-800 p-8 text-white sm:p-12">
            <Sparkles size={30} className="mb-8 text-emerald-200" />
            <h2 className="font-heading text-3xl font-bold leading-tight sm:text-4xl">
              You don't have to figure everything out at once.
            </h2>
            <p className="mt-5 text-sm leading-7 text-emerald-50/90">
              Big goals become easier when you know the next small step. Make It
              Happen helps you organise the process so you can concentrate on
              making progress.
            </p>
            <div className="mt-9 flex items-center gap-3 rounded-xl border border-white/20 bg-white/10 p-4">
              <div className="rounded-lg bg-white/15 p-2">
                <Clock3 size={20} />
              </div>
              <p className="text-sm font-semibold">
                Focus on progress, not perfection.
              </p>
            </div>
          </div>

          <div>
            <span className="text-xs font-bold uppercase tracking-widest text-brand-700">
              Why Make It Happen?
            </span>
            <h2 className="mt-4 font-heading text-3xl font-bold leading-tight text-ink sm:text-4xl">
              Your ideas deserve more than a to-do list.
            </h2>
            <p className="mt-5 text-base leading-8 text-muted">
              Sometimes the hardest part of getting something done is knowing
              where to start. Make It Happen brings your responsibilities,
              information and plans together, helping you move from thinking
              about what needs to be done to actually doing it.
            </p>
            <div className="mt-7 space-y-4">
              {[
                "Break overwhelming goals into smaller steps",
                "Keep important information organised",
                "Plan around your real availability",
                "Know what deserves your attention next",
              ].map((item) => (
                <div key={item} className="flex items-start gap-3">
                  <CheckCircle2
                    size={19}
                    className="mt-0.5 shrink-0 text-brand-600"
                  />
                  <span className="text-sm font-medium text-slate-700">
                    {item}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section id="get-started" className="px-5 pb-24 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-7xl overflow-hidden rounded-3xl bg-gradient-to-r from-brand-700 to-emerald-600 px-6 py-16 text-center text-white sm:px-12">
          <div className="mx-auto max-w-2xl">
            <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15">
              <Sparkles size={27} />
            </div>
            <h2 className="font-heading text-3xl font-extrabold sm:text-5xl">
              Ready to make it happen?
            </h2>
            <p className="mt-5 text-sm leading-7 text-emerald-50 sm:text-base">
              Start turning your goals and everyday responsibilities into
              meaningful progress. One step at a time.
            </p>
            <a
              href="#features"
              className="mt-9 inline-flex items-center gap-2 rounded-xl bg-white px-7 py-4 text-sm font-bold text-brand-700 transition hover:-translate-y-1 hover:bg-brand-50"
            >
              Get started <ArrowUpRight size={17} />
            </a>
            <p className="mt-4 text-xs text-emerald-100/80">
              Your next step starts here.
            </p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-100 px-5 py-8 sm:px-8 lg:px-10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-5 sm:flex-row">
          <a href="#" className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
              <Command size={17} />
            </div>
            <span className="font-heading font-bold">
              Make It <span className="text-brand-600">Happen.</span>
            </span>
          </a>
          <p className="text-center text-xs text-muted">
            © {new Date().getFullYear()} Make It Happen. All rights reserved.
          </p>
          <a
            href="#features"
            className="text-xs font-semibold text-slate-600 hover:text-brand-600"
          >
            Back to top ↑
          </a>
        </div>
      </footer>
    </main>
  );
}
