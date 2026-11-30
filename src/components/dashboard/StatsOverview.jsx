
import StatCard from "./StatCard";
import { dashboardStats } from "../../data/dashboardData";

export default function StatsOverview() {
  return (
    <section aria-labelledby="stats-heading">
      <div className="mb-4">
        <h2
          id="stats-heading"
          className="font-heading text-lg font-bold text-ink"
        >
          Your overview
        </h2>

        <p className="mt-1 text-sm text-muted">
          A quick look at your productivity.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {dashboardStats.map((stat) => (
          <StatCard key={stat.id} stat={stat} />
        ))}
      </div>
    </section>
  );
}