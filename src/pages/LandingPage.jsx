
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Brain,
  CalendarDays,
  Check,
  CheckCircle2,
  Circle,
  Clock3,
  Command,
  ListTodo,
  Menu,
  Moon,
  Sparkles,
  Sun,
  Target,
  X,
  Zap,
} from "lucide-react";

function LandingPage({ theme, toggleTheme }) {
  const [menuOpen, setMenuOpen] = useState(false);

  const isDark = theme === "dark";

  const features = [
    {
      icon: Sparkles,
      title: "Capture everything",
      description:
        "Bring scattered thoughts, notes, and everyday tasks into one organised space.",
    },
    {
      icon: Brain,
      title: "Break it down",
      description:
        "Turn overwhelming goals into smaller, actionable steps you can actually complete.",
    },
    {
      icon: CalendarDays,
      title: "Plan smarter",
      description:
        "Get scheduling suggestions based on your deadlines, available time, and priorities.",
    },
    {
      icon: Target,
      title: "Know what matters",
      description:
        "See your next best actions so you can focus on what deserves your attention.",
    },
    {
      icon: ListTodo,
      title: "Stay organised",
      description:
        "Manage tasks, notes, and resources without jumping between different tools.",
    },
    {
      icon: Zap,
      title: "Make real progress",
      description:
        "Spend less time figuring out what to do and more time getting things done.",
    },
  ];

  const steps = [
    {
      number: "01",
      title: "Capture your thoughts",
      description:
        "Write, paste, or upload what you need to get done. Start with whatever is on your mind.",
    },
    {
      number: "02",
      title: "Get organised",
      description:
        "Review AI-powered suggestions that turn your ideas into manageable tasks and steps.",
    },
    {
      number: "03",
      title: "Take action",
      description:
        "Choose your next best action, follow your plan, and make progress one step at a time.",
    },
  ];

  return (
    <main className="min-h-screen overflow-hidden bg-[#F8FAF8] text-[#17231F] transition-colors duration-300 dark:bg-[#101713] dark:text-white">
      {/* Navigation */}
      <header className="relative z-30">
        <nav className="mx-auto flex max-w-7xl items-center justify-between px-5 py-5 sm:px-8 lg:px-10">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#176B50] text-white">
              <Command size={22} />
            </div>

            <span className="text-lg font-bold tracking-tight sm:text-xl">
              Make<span className="text-[#22966D]">It</span>Happen
            </span>
          </Link>

          <div className="hidden items-center gap-8 md:flex">
            <a
              href="#features"
              className="text-sm font-medium text-gray-500 transition hover:text-[#22966D] dark:text-gray-300"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="text-sm font-medium text-gray-500 transition hover:text-[#22966D] dark:text-gray-300"
            >
              How it works
            </a>
            <a
              href="#about"
              className="text-sm font-medium text-gray-500 transition hover:text-[#22966D] dark:text-gray-300"
            >
              About
            </a>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            <button
              onClick={toggleTheme}
              aria-label="Toggle colour theme"
              className="rounded-xl p-2.5 text-gray-600 transition hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/10"
            >
              {isDark ? <Sun size={19} /> : <Moon size={19} />}
            </button>

            <Link
              to="/login"
              className="px-3 py-2.5 text-sm font-semibold transition hover:text-[#22966D]"
            >
              Log in
            </Link>

            <Link
              to="/signup"
              className="rounded-xl bg-[#176B50] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-green-900/10 transition hover:-translate-y-0.5 hover:bg-[#12573F]"
            >
              Get started <ArrowUpRight className="ml-1 inline" size={16} />
            </Link>
          </div>

          <div className="flex items-center gap-2 md:hidden">
            <button
              onClick={toggleTheme}
              aria-label="Toggle colour theme"
              className="rounded-lg p-2"
            >
              {isDark ? <Sun size={19} /> : <Moon size={19} />}
            </button>

            <button
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="Toggle navigation menu"
              className="rounded-lg p-2"
            >
              {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </nav>

        {/* Mobile navigation */}
        {menuOpen && (
          <div className="absolute left-4 right-4 top-20 z-40 rounded-2xl border border-gray-200 bg-white p-5 shadow-xl dark:border-white/10 dark:bg-[#1A241E] md:hidden">
            <div className="flex flex-col gap-5">
              <a href="#features" onClick={() => setMenuOpen(false)}>
                Features
              </a>
              <a href="#how-it-works" onClick={() => setMenuOpen(false)}>
                How it works
              </a>
              <a href="#about" onClick={() => setMenuOpen(false)}>
                About
              </a>

              <div className="border-t border-gray-100 pt-4 dark:border-white/10">
                <Link
                  to="/login"
                  onClick={() => setMenuOpen(false)}
                  className="block py-2 font-medium"
                >
                  Log in
                </Link>

                <Link
                  to="/signup"
                  onClick={() => setMenuOpen(false)}
                  className="mt-2 block rounded-xl bg-[#176B50] px-5 py-3 text-center font-semibold text-white"
                >
                  Get started
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Hero */}
      <section className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-24 pt-14 sm:px-8 lg:grid-cols-2 lg:px-10 lg:pb-32 lg:pt-24">
        <div className="absolute -left-40 top-20 h-96 w-96 rounded-full bg-[#22966D]/10 blur-3xl" />

        <div className="relative z-10">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-[#22966D]/20 bg-[#22966D]/10 px-4 py-2 text-sm font-medium text-[#176B50] dark:text-[#69D4A8]">
            <Sparkles size={15} />
            Your everyday productivity companion
          </div>

          <h1 className="max-w-2xl text-5xl font-bold leading-[1.12] tracking-tight sm:text-6xl lg:text-7xl">
            Stop planning endlessly.
            <span className="mt-2 block text-[#22966D]">
              Start making things happen.
            </span>
          </h1>

          <p className="mt-7 max-w-xl text-base leading-8 text-gray-500 sm:text-lg dark:text-gray-400">
            Turn overwhelming to-do lists and scattered thoughts into clear,
            manageable actions. Spend less time figuring things out and more
            time getting things done.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link
              to="/signup"
              className="inline-flex items-center justify-center rounded-xl bg-[#176B50] px-7 py-4 font-semibold text-white shadow-xl shadow-green-900/15 transition hover:-translate-y-1 hover:bg-[#12573F]"
            >
              Start making it happen
              <ArrowRight className="ml-2" size={18} />
            </Link>

            <a
              href="#how-it-works"
              className="inline-flex items-center justify-center rounded-xl border border-gray-200 px-7 py-4 font-semibold transition hover:bg-gray-100 dark:border-white/15 dark:hover:bg-white/5"
            >
              See how it works
            </a>
          </div>

          <div className="mt-9 flex items-center gap-3 text-sm text-gray-500 dark:text-gray-400">
            <CheckCircle2 className="shrink-0 text-[#22966D]" size={19} />
            Capture, organise, plan, and take action.
          </div>
        </div>

        {/* Product preview */}
        <div className="relative mx-auto w-full max-w-xl">
          <div className="absolute -inset-8 rounded-full bg-[#22966D]/10 blur-3xl" />

          <div className="relative rounded-3xl border border-gray-200 bg-white p-5 shadow-2xl shadow-gray-900/10 sm:p-7 dark:border-white/10 dark:bg-[#1A241E]">
            <div className="flex items-center justify-between border-b border-gray-100 pb-5 dark:border-white/10">
              <div>
                <p className="text-xs font-medium text-gray-400">
                  YOUR WORKSPACE
                </p>
                <h3 className="mt-1 text-xl font-bold">
                  Your day, simplified.
                </h3>
              </div>

              <div className="rounded-xl bg-[#22966D]/10 p-3 text-[#22966D]">
                <Zap size={22} />
              </div>
            </div>

            <div className="mt-6 rounded-2xl bg-[#F4F8F5] p-5 dark:bg-[#25342B]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#176B50] dark:text-[#69D4A8]">
                  <Sparkles size={16} />
                  Your next best actions
                </div>
                <span className="rounded-full bg-[#22966D]/10 px-2.5 py-1 text-xs font-semibold text-[#22966D]">
                  3 suggestions
                </span>
              </div>

              <div className="mt-5 space-y-5">
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 shrink-0 text-[#22966D]"
                    size={20}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">
                      Complete project proposal
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      High priority · 30 minutes
                    </p>
                  </div>
                  <span className="rounded-full bg-[#22966D]/10 px-2 py-1 text-[10px] font-semibold text-[#22966D]">
                    Focus
                  </span>
                </div>

                <div className="flex items-start gap-3">
                  <Circle
                    className="mt-0.5 shrink-0 text-gray-300 dark:text-gray-500"
                    size={20}
                  />
                  <div>
                    <p className="text-sm font-semibold">
                      Review lecture notes
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      Medium priority · 20 minutes
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Circle
                    className="mt-0.5 shrink-0 text-gray-300 dark:text-gray-500"
                    size={20}
                  />
                  <div>
                    <p className="text-sm font-semibold">
                      Prepare for team meeting
                    </p>
                    <p className="mt-1 text-xs text-gray-400">
                      Upcoming · 15 minutes
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4">
              <div className="rounded-2xl border border-gray-100 p-4 dark:border-white/10">
                <ListTodo className="text-[#22966D]" size={21} />
                <p className="mt-3 text-2xl font-bold">12</p>
                <p className="text-xs text-gray-400">Tasks organised</p>
              </div>

              <div className="rounded-2xl border border-gray-100 p-4 dark:border-white/10">
                <Clock3 className="text-[#22966D]" size={21} />
                <p className="mt-3 text-2xl font-bold">3</p>
                <p className="text-xs text-gray-400">Suggested actions</p>
              </div>
            </div>

            <div className="mt-5 flex items-start gap-3 rounded-xl bg-[#22966D]/10 p-4">
              <div className="rounded-lg bg-[#22966D] p-2 text-white">
                <Sparkles size={17} />
              </div>

              <p className="text-xs leading-5 text-gray-600 dark:text-gray-300">
                <strong className="text-[#176B50] dark:text-[#69D4A8]">
                  AI suggestion:
                </strong>{" "}
                Start with your project proposal. Break it into smaller steps
                and work through them one at a time.
              </p>
            </div>

            <p className="mt-4 text-center text-[10px] text-gray-400">
              Illustrative product preview
            </p>
          </div>
        </div>
      </section>

      {/* Features */}
      <section
        id="features"
        className="bg-white px-5 py-24 sm:px-8 lg:px-10 dark:bg-[#151E18]"
      >
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-bold tracking-widest text-[#22966D]">
              WHAT YOU CAN DO
            </p>

            <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
              Everything you need to move forward.
            </h2>

            <p className="mt-5 leading-7 text-gray-500 dark:text-gray-400">
              A simpler way to manage everyday tasks, organise your thoughts,
              and make progress on what matters.
            </p>
          </div>

          <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => {
              const Icon = feature.icon;

              return (
                <article
                  key={feature.title}
                  className="rounded-3xl border border-gray-100 bg-[#F8FAF8] p-7 transition duration-300 hover:-translate-y-1 hover:shadow-xl dark:border-white/10 dark:bg-[#1A241E]"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#22966D]/10 text-[#22966D]">
                    <Icon size={23} />
                  </div>

                  <h3 className="mt-6 text-lg font-bold">
                    {feature.title}
                  </h3>

                  <p className="mt-3 text-sm leading-7 text-gray-500 dark:text-gray-400">
                    {feature.description}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section
        id="how-it-works"
        className="px-5 py-24 sm:px-8 lg:px-10"
      >
        <div className="mx-auto max-w-7xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-bold tracking-widest text-[#22966D]">
              HOW IT WORKS
            </p>

            <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
              From scattered thoughts to real progress.
            </h2>

            <p className="mt-5 leading-7 text-gray-500 dark:text-gray-400">
              Three simple steps to take control of your everyday tasks.
            </p>
          </div>

          <div className="mt-16 grid gap-10 md:grid-cols-3">
            {steps.map((step) => (
              <article key={step.number} className="relative">
                <span className="text-5xl font-bold text-[#22966D]/30">
                  {step.number}
                </span>

                <h3 className="mt-5 text-xl font-bold">
                  {step.title}
                </h3>

                <p className="mt-3 text-sm leading-7 text-gray-500 dark:text-gray-400">
                  {step.description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Call to action */}
      <section id="about" className="px-5 pb-24 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-7xl overflow-hidden rounded-[2rem] bg-[#176B50] px-6 py-16 text-center text-white sm:px-12">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
            <Check size={25} />
          </div>

          <h2 className="mt-6 text-3xl font-bold sm:text-4xl">
            Your next step starts here.
          </h2>

          <p className="mx-auto mt-5 max-w-xl text-sm leading-7 text-white/75 sm:text-base">
            You don't need another complicated system. You need a simpler way
            to get things done.
          </p>

          <Link
            to="/signup"
            className="mt-8 inline-flex items-center rounded-xl bg-white px-7 py-4 font-semibold text-[#176B50] transition hover:-translate-y-1 hover:bg-gray-100"
          >
            Get started
            <ArrowRight className="ml-2" size={18} />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-gray-200 px-5 py-8 sm:px-8 lg:px-10 dark:border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 sm:flex-row">
          <Link to="/" className="text-lg font-bold">
            Make<span className="text-[#22966D]">It</span>Happen
          </Link>

          <p className="text-sm text-gray-400">
            Make progress, one step at a time.
          </p>

          <p className="text-sm text-gray-400">
            © {new Date().getFullYear()} Make It Happen.
          </p>
        </div>
      </footer>
    </main>
  );
}

export default LandingPage;