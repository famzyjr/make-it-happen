import { ArrowRight, CalendarDays, Inbox, ListTodo } from "lucide-react";
import { Link } from "react-router-dom";
import { PageContainer, PageHeader } from "../components/ui/Page";
import { Card } from "../components/ui/Primitives";

const shortcuts = [
  { to: "/tasks", title: "My Tasks", description: "Review and organise your tasks.", icon: ListTodo },
  { to: "/calendar", title: "Calendar", description: "See the time you’ve set aside.", icon: CalendarDays },
];

export default function TodayPage() {
  const date = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date());

  return (
    <PageContainer>
      <PageHeader title="Today" description={date} />

      <Card as={Link} to="/capture" className="ui-card-link border-soft-green bg-brand-50 p-5 sm:p-7">
        <div className="flex items-center gap-3 sm:gap-4">
          <span className="ui-icon-tile bg-surface"><Inbox size={23} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold tracking-tight text-ink">Capture what’s on your mind</h2>
            <p className="ui-description text-ink">Save an idea or something you need to do.</p>
          </div>
          <ArrowRight size={20} className="shrink-0 text-primary" aria-hidden="true" />
        </div>
      </Card>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {shortcuts.map(({ to, title, description, icon: Icon }) => (
          <Card as={Link} key={to} to={to} className="ui-card-link p-5">
            <div className="flex items-center gap-3">
              <span className="ui-icon-tile"><Icon size={21} aria-hidden="true" /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold text-ink">{title}</h2>
                <p className="ui-description">{description}</p>
              </div>
              <ArrowRight size={18} className="shrink-0 text-primary" aria-hidden="true" />
            </div>
          </Card>
        ))}
      </div>
    </PageContainer>
  );
}
