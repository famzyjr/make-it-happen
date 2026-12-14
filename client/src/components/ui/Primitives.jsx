import { useId } from "react";
import { Link } from "react-router-dom";

export function Button({ variant = "primary", type = "button", className = "", ...props }) {
  return <button type={type} className={`ui-button ui-button--${variant} ${className}`} {...props} />;
}

export function ButtonLink({ variant = "primary", className = "", ...props }) {
  return <Link className={`ui-button ui-button--${variant} ${className}`} {...props} />;
}

export function Card({ as: Element = "div", className = "", ...props }) {
  return <Element className={`ui-card ${className}`} {...props} />;
}

export function Badge({ tone = "neutral", children }) {
  return <span className={`ui-badge ui-tone--${tone}`}>{children}</span>;
}

export function Field({ id, label, hint, error, children }) {
  return (
    <div>
      <label className="ui-label" htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="ui-field-message text-muted" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="ui-field-message text-error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  );
}

export function FormControl({ as: Element = "input", id, label, hint, error, className = "", ...props }) {
  const generatedId = useId();
  const controlId = id || generatedId;
  const describedBy = [props["aria-describedby"], hint && `${controlId}-hint`, error && `${controlId}-error`]
    .filter(Boolean).join(" ");

  return (
    <Field id={controlId} label={label} hint={hint} error={error}>
      <Element
        {...props}
        id={controlId}
        className={`ui-control ${className}`}
        aria-invalid={error ? true : props["aria-invalid"]}
        aria-describedby={describedBy || undefined}
      />
    </Field>
  );
}
