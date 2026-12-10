
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import AuthLayout from "./AuthLayout";
import PasswordField from "./PasswordField";
import { useAuth } from "../../context/AuthContext";

const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .refine((value) => [...value].length >= 2, "Name must have at least 2 characters")
      .refine((value) => [...value].length <= 60, "Name is too long"),

    email: z
      .string()
      .trim()
      .min(1, "Email is required")
      .refine((value) => [...value.toLowerCase()].length <= 254, "Email is too long")
      .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, "Enter a valid email address"),

    password: z
      .string()
      .refine((value) => [...value].length >= 8, "Password must have at least 8 characters")
      .refine((value) => [...value].length <= 128, "Password is too long")
      .regex(/[A-Z]/, "Include at least one uppercase letter")
      .regex(/[0-9]/, "Include at least one number"),

    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine(
    (values) => values.password === values.confirmPassword,
    {
      message: "Passwords do not match",
      path: ["confirmPassword"],
    }
  );

export default function RegisterPage() {
  const navigate = useNavigate();
  const { register: createAccount } = useAuth();
  const [submitError, setSubmitError] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  });

  async function onSubmit(values) {
    setSubmitError("");

    try {
      await createAccount({
        name: values.name,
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
      title="Create your account"
      description="Start turning your ideas and everyday responsibilities into action."
      footer={
        <>
          Already have an account?{" "}
          <Link
            to="/login"
            className="font-bold text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-indigo"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className="space-y-5"
      >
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
            htmlFor="register-name"
            className="mb-2 block text-sm font-semibold text-ink"
          >
            Full name
          </label>

          <input
            id="register-name"
            type="text"
            autoComplete="name"
            placeholder="Enter your full name"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={
              errors.name ? "register-name-error" : undefined
            }
            {...register("name")}
            className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-indigo focus:ring-2 focus:ring-brand-100"
          />

          {errors.name && (
            <p id="register-name-error" role="alert" className="mt-2 text-xs font-medium text-red-700">
              {errors.name.message}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="register-email"
            className="mb-2 block text-sm font-semibold text-ink"
          >
            Email address
          </label>

          <input
            id="register-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={
              errors.email ? "register-email-error" : undefined
            }
            {...register("email")}
            className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-indigo focus:ring-2 focus:ring-brand-100"
          />

          {errors.email && (
            <p id="register-email-error" role="alert" className="mt-2 text-xs font-medium text-red-700">
              {errors.email.message}
            </p>
          )}
        </div>

        <PasswordField
          id="register-password"
          label="Password"
          autoComplete="new-password"
          register={register("password")}
          error={errors.password?.message}
        />

        <PasswordField
          id="register-confirm-password"
          label="Confirm password"
          autoComplete="new-password"
          register={register("confirmPassword")}
          error={errors.confirmPassword?.message}
        />

        <p className="text-xs leading-5 text-muted">
          Use at least 8 characters, including an uppercase letter and a number.
        </p>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-xl bg-indigo px-5 py-3.5 text-sm font-bold text-white transition hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? "Creating account..." : "Create account"}
        </button>
      </form>
    </AuthLayout>
  );
}
