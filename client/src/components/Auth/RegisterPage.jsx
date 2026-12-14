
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
  const { state } = useLocation();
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

      navigate(workspaceReturnPath(state?.from), { replace: true });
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
          <ButtonLink
            to="/login"
            variant="ghost"
            state={state}
          >
            Sign in
          </ButtonLink>
        </>
      }
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        noValidate
        className="space-y-5"
      >
        {submitError && <Feedback tone="error">{submitError}</Feedback>}

        <FormControl
          id="register-name"
          label="Full name"
          autoComplete="name"
          error={errors.name?.message}
          {...register("name")}
        />
        <FormControl
          id="register-email"
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          error={errors.email?.message}
          {...register("email")}
        />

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

        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? "Creating account..." : "Create account"}
        </Button>
      </form>
    </AuthLayout>
  );
}
