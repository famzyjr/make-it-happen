import { ArrowRight, Clock3, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { EmptyState, ErrorState, LoadingState } from "../ui/Feedback";
import { Badge, ButtonLink, Card } from "../ui/Primitives";
import { useDoNext } from "./useDoNext";
import { formatEstimate } from "./todayStats";

export default function DoNextSection({ className = "" }) {
  const { items, isLoadingDoNext, doNextError, refreshDoNext } = useDoNext();

  return (
    <section aria-labelledby="today-do-next-heading" className={className}>
      <div className="mb-3">
        <h2 id="today-do-next-heading" className="text-lg font-bold text-ink">Do next</h2>
        <p className="ui-description mt-1">Ranked suggestions for what to work on first.</p>
      </div>

      {isLoadingDoNext && <LoadingState>Loading recommendations…</LoadingState>}
      {!isLoadingDoNext && doNextError && (
        <ErrorState onRetry={() => void refreshDoNext()}>{doNextError}</ErrorState>
      )}
      {!isLoadingDoNext && !doNextError && items.length === 0 && (
        <EmptyState
          icon={Sparkles}
          title="Nothing recommended right now"
          description="Add tasks with deadlines and priorities, and your next actions will appear here."
          action={<ButtonLink variant="secondary" to="/tasks">View My Tasks</ButtonLink>}
        />
      )}
      {!isLoadingDoNext && !doNextError && items.length > 0 && (
        <ol className="space-y-3">
          {items.map((item, index) => {
            const estimate = item.nextSubtask ? formatEstimate(item.nextSubtask.estimatedMinutes) : "";
            return (
              <Card as="li" key={item.taskId} className="p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="ui-icon-tile" aria-hidden="true">{index + 1}</span>
                  <div className="min-w-0 flex-1 space-y-2">
                    <h3 className="font-semibold wrap-anywhere text-ink">
                      <Link
                        to={`/tasks/${encodeURIComponent(item.taskId)}`}
                        className="inline-flex min-h-11 items-center hover:underline"
                      >
                        {item.title}
                        <ArrowRight size={16} className="ml-1 shrink-0 text-primary" aria-hidden="true" />
                      </Link>
                    </h3>
                    <p className="text-sm wrap-anywhere text-muted">{item.reason}</p>
                    {item.nextSubtask ? (
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
                        <Badge tone="success">Next step</Badge>
                        <span className="wrap-anywhere font-medium">{item.nextSubtask.title}</span>
                        {estimate && (
                          <span className="inline-flex items-center gap-1 text-xs text-muted">
                            <Clock3 size={14} aria-hidden="true" />
                            {estimate}
                          </span>
                        )}
                      </p>
                    ) : (
                      <p className="text-sm text-muted">No remaining subtasks — open the task to finish it.</p>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </ol>
      )}
    </section>
  );
}
