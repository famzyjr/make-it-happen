
import {
  ListTodo,
  CircleCheck,
  Timer,
  AlertCircle,
  ArrowUpRight,
} from "lucide-react";

const icons = {
  ListTodo,
  CircleCheck,
  Timer,
  AlertCircle,
};

const colorStyles = {
  blue: "bg-blue-50 text-blue-700",
  green: "bg-emerald-50 text-emerald-700",
  orange: "bg-orange-50 text-orange-700",
  red: "bg-red-50 text-red-700",
};

export default function StatCard({ stat }) {
  const Icon = icons[stat.icon] || ListTodo;

  return (
    <article
      aria-label={`${stat.title}: ${stat.value}`}
      className="rounded-2xl border border-slate-100 bg-white p-5 transition hover:-translate-y-1 hover:shadow-lg hover:shadow-slate-900/5"
    >
      <div className="flex items-start justify-between">
        <div
          className={`flex h-11 w-11 items-center justify-center rounded-xl ${
            colorStyles[stat.color] || colorStyles.blue
          }`}
        >
          <Icon size={21} aria-hidden="true" />
        </div>

        <ArrowUpRight
          size={17}
          className="text-slate-300"
          aria-hidden="true"
        />
      </div>

      <div className="mt-5">
        <p className="text-sm font-medium text-muted">
          {stat.title}
        </p>

        <p className="mt-1 font-heading text-3xl font-extrabold text-ink">
          {stat.value}
        </p>

        <p className="mt-2 text-xs text-muted">
          {stat.description}
        </p>
      </div>
    </article>
  );
}