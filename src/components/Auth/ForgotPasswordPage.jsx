
import { useState } from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import AuthLayout from "../../components/auth/AuthLayout";

const schema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Email is required")
    .email("Enter a valid email address"),
});

export default function ForgotPasswordPage() {
  const [submitted, setSubmitted] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { email: "" },
  });

  function onSubmit() {
    setSubmitted(true);
  }

  return (
    <AuthLayout
      title="Forgot your password?"
      description="Enter your email address and we'll help you get back on track."
      footer={
        <Link
          to="/login"
          className="font-bold text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600"
        >
          Back to sign in
        </Link>
      }
    >
      {submitted ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-brand-100 bg-brand-50 p-5 text-center"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-700">
            ✓
          </div>
          <h2 className="mt-4 font-heading font-bold text-ink">
            Request received
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            This is a frontend demonstration. Password reset emails
            will be available when the backend is connected.
          </p>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit(onSubmit)}
          noValidate
          className="space-y-5"
        >
          <div>
            <label
              htmlFor="forgot-email"
              className="mb-2 block text-sm font-semibold text-ink"
            >
              Email address
            </label>

            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={
                errors.email ? "forgot-email-error" : undefined
              }
              {...register("email")}
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
            />

            {errors.email && (
              <p
                id="forgot-email-error"
                role="alert"
                className="mt-2 text-xs font-medium text-red-700"
              >
                {errors.email.message}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-xl bg-brand-600 px-5 py-3.5 text-sm font-bold text-white transition hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700 disabled:opacity-60"
          >
            Send reset instructions
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
