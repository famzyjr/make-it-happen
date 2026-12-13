
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import AuthLayout from "./AuthLayout";
import PasswordField from "./PasswordField";
import { useAuth } from "../../context/AuthContext";

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .refine((value) => [...value].length >= 3, "Enter your email address")
    .refine((value) => [...value].length <= 254, "Email is too long"),

  password: z
    .string()
    .min(1, "Password is required")
    .refine((value) => [...value].length <= 128, "Password is too long"),
});

export default function LoginPage() {
  const navigate = useNavigate();
  const { login, logoutStatus } = useAuth();
  const [submitError, setSubmitError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  async function onSubmit(values) {
    setSubmitError("");

    try {
      await login({
        email: values.email,
        password: values.password,
      });
      navigate("/dashboard", { replace: true });
    } catch (error) {
      setSubmitError(
        error.message || "Something went wrong. Please try again."
      );
    }
  }

  return (
    <AuthLayout
      title="Welcome back"
      description="Sign in to continue organising your goals and getting things done."
      footer={
        <>
          Don't have an account?{" "}
          <Link
            to="/register"
            className="font-bold text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-indigo"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className="space-y-5"
      >
        {logoutStatus?.status === "pending" && (
          <p role="status" className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            You are signed out locally. Waiting for server revocation confirmation.
          </p>
        )}

        {logoutStatus?.status === "unconfirmed" && (
          <p
            role="alert"
            className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800"
          >
            {logoutStatus.message}
          </p>
        )}

        {logoutStatus?.status === "confirmed" && (
          <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
            You are signed out and server revocation was confirmed.
          </p>
        )}

        {submitError && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
          >
            {submitError}
          </p>
        )}

        <div>
          <label
            htmlFor="login-email"
            className="mb-2 block text-sm font-semibold text-ink"
          >
            Email address
          </label>

          <input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={
              errors.email ? "login-email-error" : undefined
            }
            {...register("email")}
            className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-indigo focus:ring-2 focus:ring-brand-100"
          />

          {errors.email && (
            <p
              id="login-email-error"
              role="alert"
              className="mt-2 text-xs font-medium text-red-700"
            >
              {errors.email.message}
            </p>
          )}
        </div>

        <PasswordField
          id="login-password"
          register={register("password")}
          error={errors.password?.message}
        />

        <div className="flex justify-end">
          <Link
            to="/forgot-password"
            className="text-sm font-semibold text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-indigo"
          >
            Forgot password?
          </Link>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-xl bg-indigo px-5 py-3.5 text-sm font-bold text-white transition hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </AuthLayout>
  );
}
