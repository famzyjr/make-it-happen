import { AlertCircle, LoaderCircle } from "lucide-react";
import { Button, Card } from "./Primitives";

export function Feedback({ tone = "info", id, children }) {
  return (
    <div id={id} className={`ui-feedback ui-tone--${tone}`} role={tone === "error" || tone === "warning" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export function LoadingState({ children = "Loading…" }) {
  return (
    <div className="ui-loading" role="status">
      <LoaderCircle size={19} className="motion-safe:animate-spin" aria-hidden="true" />
      {children}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <Card className="ui-empty">
      {Icon && <span className="ui-icon-tile"><Icon size={22} aria-hidden="true" /></span>}
      <h2 className="font-semibold text-ink">{title}</h2>
      {description && <p className="ui-description">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </Card>
  );
}

export function ErrorState({ children, onRetry, retryLabel = "Try again" }) {
  return (
    <Card className="ui-empty">
      <Feedback tone="error">
        <AlertCircle size={18} className="shrink-0" aria-hidden="true" />
        {children}
      </Feedback>
      {onRetry && <Button className="mt-4" variant="secondary" onClick={onRetry}>{retryLabel}</Button>}
    </Card>
  );
}
