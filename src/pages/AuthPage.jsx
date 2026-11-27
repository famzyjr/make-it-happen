
import { useState } from "react";
import { Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Moon,
  Sun,
  Sparkles,
} from "lucide-react";

const loginSchema = z.object({
  email: z.string().min(1, "Email is required").email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

const signupSchema = z
  .object({
    name: z.string().min(2, "Name must be at least 2 characters"),
    email: z.string().min(1, "Email is required").email("Enter a valid email"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

function AuthPage({ type = "login", theme, toggleTheme }) {
  const isSignup = type === "signup";
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(isSignup ? signupSchema : loginSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  });

  const onSubmit = (data) => {
    console.log("Form data:", data);
    setMessage(
      isSignup
        ? "Your sign-up form is valid. Account creation will be connected to the backend soon."
        : "Your login form is valid. Authentication will be connected to the backend soon."
    );
  };

  const inputClass =
    "w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-[#22966D] focus:ring-4 focus:ring-[#22966D]/10 dark:border-white/10 dark:bg-white/5 dark:text-white";

  const errorClass = "mt-1.5 text-xs text-red-500";

  return (
    <main className="flex min-h-screen bg-[#F8FAF8] text-gray-900 dark:bg-[#101713] dark:text-white">
      <section className="relative flex w-full flex-col justify-center px-5 py-10 sm:px-10 lg:w-1/2 lg:px-20">
        <div className="absolute left-5 top-6 sm:left-10 lg:left-20">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm text-gray-500 transition hover:text-[#176B50] dark:text-gray-400 dark:hover:text-[#55C99B]"
          >
            <ArrowLeft size={17} />
            Back to home
          </Link>
        </div>

        <div className="absolute right-5 top-6 sm:right-10 lg:right-20">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle colour theme"
            className="rounded-xl border border-gray-200 p-2.5 text-gray-600 transition hover:bg-gray-100 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/10"
          >
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>

        <div className="mx-auto w-full max-w-md pt-12">
          <Link to="/" className="mb-10 inline-flex items-center gap-2">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#176B50] text-white">
              <Sparkles size={21} />
            </span>
            <span className="text-xl font-bold tracking-tight">
              Make It <span className="text-[#22966D]">Happen</span>
            </span>
          </Link>

          <div className="mb-8">
            <p className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-[#22966D]">
              {isSignup ? "Get started" : "Welcome back"}
            </p>

            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
              {isSignup ? "Create your account" : "Good to see you again."}
            </h1>

            <p className="mt-3 text-sm leading-6 text-gray-500 dark:text-gray-400">
              {isSignup
                ? "Create an account and start turning your plans into progress."
                : "Sign in to pick up where you left off and keep making progress."}
            </p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            {isSignup && (
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Full name
                </label>
                <input
                  {...register("name")}
                  type="text"
                  placeholder="Enter your full name"
                  className={inputClass}
                />
                {errors.name && (
                  <p className={errorClass}>{errors.name.message}</p>
                )}
              </div>
            )}

            <div>
              <label className="mb-2 block text-sm font-medium">
                Email address
              </label>
              <input
                {...register("email")}
                type="email"
                placeholder="you@example.com"
                className={inputClass}
              />
              {errors.email && (
                <p className={errorClass}>{errors.email.message}</p>
              )}
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium">
                Password
              </label>
              <div className="relative">
                <input
                  {...register("password")}
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  className={`${inputClass} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-white"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {errors.password && (
                <p className={errorClass}>{errors.password.message}</p>
              )}
            </div>

            {isSignup && (
              <div>
                <label className="mb-2 block text-sm font-medium">
                  Confirm password
                </label>
                <input
                  {...register("confirmPassword")}
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password again"
                  className={inputClass}
                />
                {errors.confirmPassword && (
                  <p className={errorClass}>
                    {errors.confirmPassword.message}
                  </p>
                )}
              </div>
            )}

            {message && (
              <div
                role="status"
                className="rounded-xl border border-[#22966D]/20 bg-[#22966D]/10 p-3 text-sm leading-6 text-[#176B50] dark:text-[#70D9AE]"
              >
                {message}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-xl bg-[#176B50] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#12573F] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSignup ? "Create account" : "Sign in"}
            </button>
          </form>

          <p className="mt-7 text-center text-sm text-gray-500 dark:text-gray-400">
            {isSignup ? "Already have an account?" : "Don't have an account?"}{" "}
            <Link
              to={isSignup ? "/login" : "/signup"}
              className="font-semibold text-[#176B50] hover:underline dark:text-[#55C99B]"
            >
              {isSignup ? "Sign in" : "Create account"}
            </Link>
          </p>
        </div>
      </section>

      <aside className="relative hidden overflow-hidden bg-[#176B50] p-12 text-white lg:flex lg:w-1/2 lg:flex-col lg:justify-between">
        <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full border border-white/10" />
        <div className="absolute -bottom-40 -left-20 h-[30rem] w-[30rem] rounded-full border border-white/10" />

        <div className="relative z-10">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
            <Sparkles size={24} />
          </div>
        </div>

        <div className="relative z-10 max-w-lg">
          <p className="mb-5 text-sm font-semibold uppercase tracking-[0.2em] text-emerald-200">
            Make progress, every day
          </p>
          <h2 className="text-4xl font-bold leading-tight xl:text-5xl">
            Big goals become easier when you know your next step.
          </h2>
          <p className="mt-6 max-w-md text-base leading-8 text-emerald-100">
            Capture your ideas, break down complicated tasks, and build a
            clearer path from intention to action.
          </p>
        </div>

        <p className="relative z-10 text-sm text-emerald-100/70">
          Less overwhelm. More meaningful progress.
        </p>
      </aside>
    </main>
  );
}

export default AuthPage;
