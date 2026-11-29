
import { useAuth } from "../context/AuthContext";
import { LogOut, Sparkles } from "lucide-react";

export default function DashboardPage() {
  const { user, logout } = useAuth();

  return (
    <main className="min-h-screen bg-page p-6 sm:p-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm text-muted">Your workspace</p>
            <h1 className="mt-2 font-heading text-3xl font-bold text-ink">
              Welcome, {user?.name}!
            </h1>
          </div>

          <button
            onClick={logout}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            <LogOut size={17} aria-hidden="true" />
            Sign out
          </button>
        </header>

        <section className="mt-10 rounded-2xl border border-brand-100 bg-white p-7">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-brand-100 p-3 text-brand-700">
              <Sparkles size={22} aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-heading text-xl font-bold text-ink">
                Your journey starts here.
              </h2>
              <p className="mt-1 text-sm text-muted">
                Your full productivity dashboard will be built next.
              </p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
