import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button, Field } from "../ui/Primitives";

export default function PasswordField({
  label = "Password",
  register,
  error,
  autoComplete = "current-password",
  id,
}) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;

  return (
    <Field id={id} label={label} error={error}>
      <div className="relative">
        <input
          {...register}
          id={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="ui-control pr-12"
        />
        <Button
          variant="ghost"
          className="ui-icon-button absolute right-px top-1/2 -translate-y-1/2"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
        >
          <Icon size={18} aria-hidden="true" />
        </Button>
      </div>
    </Field>
  );
}
