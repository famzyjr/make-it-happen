
import { Sparkles, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

export default function WelcomeBanner({ user }) {
  const hour = new Date().getHours();

  const greeting =
    hour < 12
      ? "Good morning"
      : hour < 17
        ? "Good afternoon"
        : "Good evening";

  const firstName = user?.name?.trim().split(/\s+/)[0] || "there";

  return (
    <section
      aria-labelledby="welcome-heading"
      className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 to-emerald-600 p-6 text-white sm:p-8"
    >
      <div
        aria-hidden="true"
        className="absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10 blur-3xl"
      />

      <div
        aria-hidden="true"
        className="absolute -bottom-24 right-1/3 h-48 w-48 rounded-full bg-emerald-300/20 blur-3xl"
      />

      <div className="relative z-10 max-w-2xl">
        <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold">
          <Sparkles size={15} aria-hidden="true" />
          Your personal productivity workspace
        </div>

        <h2
          id="welcome-heading"
          className="font-heading text-3xl font-extrabold sm:text-4xl"
        >
          {greeting}, {firstName}!
        </h2>

        <p className="mt-3 max-w-lg text-sm leading-7 text-emerald-50 sm:text-base">
          You don't have to do everything at once. Let's focus on
          what matters and make today count.
        </p>

        <div className="mt-7">
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-brand-700 transition hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
          >
            View today's plan
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}