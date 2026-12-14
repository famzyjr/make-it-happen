import { ArrowRight, Inbox } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "../ui/Primitives";
import { CAPTURE_MODES, capturePath } from "./captureModes";

export default function CaptureShortcuts() {
  return (
    <section aria-labelledby="today-capture-heading" className="space-y-3">
      <Card as={Link} to={capturePath()} className="ui-card-link border-soft-green bg-brand-50 p-5 sm:p-7">
        <div className="flex items-center gap-3 sm:gap-4">
          <span className="ui-icon-tile bg-surface"><Inbox size={23} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="today-capture-heading" className="text-lg font-bold tracking-tight text-ink">Capture what&apos;s on your mind</h2>
            <p className="ui-description text-ink">Save an idea or something you need to do.</p>
          </div>
          <ArrowRight size={20} className="shrink-0 text-primary" aria-hidden="true" />
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {CAPTURE_MODES.map(({ mode, label, description, icon: Icon }) => (
          <Card as={Link} key={mode} to={capturePath(mode)} className="ui-card-link p-4">
            <span className="ui-icon-tile"><Icon size={21} aria-hidden="true" /></span>
            <span className="mt-3 block font-semibold text-ink">{label}</span>
            <span className="ui-description mt-0">{description}</span>
          </Card>
        ))}
      </div>
    </section>
  );
}
