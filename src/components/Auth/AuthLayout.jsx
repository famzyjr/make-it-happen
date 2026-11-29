import { Command, ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";

export default function AuthLayout({ children, title, description, footer }) {
  return (
    <main className="min-h-screen bg-page px-5 py-8 sm:px-8">
      <a
        href="#auth-content"
        className="sr-only z-50 rounded-lg bg-white p-3 text-brand-700 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to form
      </a>

      <div className="mx-auto flex max-w-7xl items-center justify-between">
        <Link
          to="/"
          className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-600"
          aria-label="Make It Happen home"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Command size={21} aria-hidden="true" />
          </span>
          <span className="font-heading text-lg font-extrabold">
            Make It <span className="text-brand-600">Happen.</span>
          </span>
        </Link>

        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back home
        </Link>
      </div>

      <div
        id="auth-content"
        tabIndex={-1}
        className="mx-auto mt-12 w-full max-w-md scroll-mt-8 focus:outline-none sm:mt-16"
      >
        <div className="rounded-3xl border border-slate-100 bg-white p-6 shadow-xl shadow-slate-900/5 sm:p-9">
          <div className="mb-8 text-center">
            <h1 className="font-heading text-3xl font-extrabold text-ink">
              {title}
            </h1>

            <p className="mt-3 text-sm leading-6 text-muted">{description}</p>
          </div>

          {children}

          {footer && (
            <div className="mt-7 border-t border-slate-100 pt-6 text-center text-sm text-muted">
              {footer}
            </div>
          )}
        </div>

        <p className="mt-7 text-center text-xs text-muted">
          Organise your thoughts. Focus on what matters. Make it happen.
        </p>
      </div>
    </main>
  );
}
