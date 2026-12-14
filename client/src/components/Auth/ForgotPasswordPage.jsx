import AuthLayout from "./AuthLayout";
import { ButtonLink } from "../ui/Primitives";

export default function ForgotPasswordPage() {
  return (
    <AuthLayout
      title="Forgot your password?"
      description="Password reset emails are currently unavailable. Contact the administrator for help accessing your account."
    >
      <ButtonLink to="/login" variant="secondary" className="w-full">Back to sign in</ButtonLink>
    </AuthLayout>
  );
}
