
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import AuthLayout from "./AuthLayout";
import PasswordField from "./PasswordField";
import { Feedback } from "../ui/Feedback";
import { Button, ButtonLink, FormControl } from "../ui/Primitives";
import { workspaceReturnPath } from "../../routes/workspacePaths";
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
  const { state } = useLocation();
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
      navigate(workspaceReturnPath(state?.from), { replace: true });
    } catch (error) {
      setSubmitError(
        error.message || "Something went wrong. Please try again."
      );
    }
  }

  return (
    <AuthLayout
      title="Welcome back"
      description="Sign in to access your workspace."
      footer={
        <>
          Don't have an account?{" "}
          <ButtonLink
            to="/register"
            variant="ghost"
            state={state}
          >
            Create an account
          </ButtonLink>
        </>
      }
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className="space-y-5"
      >
        {logoutStatus?.status === "pending" && (
          <Feedback>You are signed out locally. Waiting for server revocation confirmation.</Feedback>
        )}
        {logoutStatus?.status === "unconfirmed" && (
          <Feedback tone="warning">{logoutStatus.message}</Feedback>
        )}
        {logoutStatus?.status === "confirmed" && (
          <Feedback tone="success">You are signed out and server revocation was confirmed.</Feedback>
        )}

        {submitError && <Feedback tone="error">{submitError}</Feedback>}

        <FormControl
          id="login-email"
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          {...register("email")}
        />

        <PasswordField
          id="login-password"
          register={register("password")}
          error={errors.password?.message}
        />

        <div className="flex justify-end">
          <ButtonLink
            to="/forgot-password"
            variant="ghost"
          >
            Forgot password?
          </ButtonLink>
        </div>

        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? "Signing in..." : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
