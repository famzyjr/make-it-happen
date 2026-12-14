import { ArrowLeft } from "lucide-react";
import Brand from "../ui/Brand";
import { ButtonLink, Card } from "../ui/Primitives";

export default function AuthLayout({ children, title, description, footer }) {
  return (
    <div className="ui-auth-frame">
      <a href="#auth-content" className="app-skip ui-button ui-button--primary">Skip to form</a>
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
        <Brand />
        <ButtonLink to="/" variant="ghost">
          <ArrowLeft size={16} aria-hidden="true" /> Home
        </ButtonLink>
      </header>

      <main id="auth-content" tabIndex={-1} className="mx-auto my-8 w-full max-w-md outline-none sm:my-12">
        <Card className="p-5 sm:p-8">
          <header className="mb-6">
            <h1 className="ui-page-title">{title}</h1>
            <p className="ui-description">{description}</p>
          </header>
          {children}
          {footer && (
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-1 border-t border-line pt-3 text-sm text-muted">
              {footer}
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
