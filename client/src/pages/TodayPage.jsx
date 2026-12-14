import { PageContainer, PageHeader } from "../components/ui/Page";
import CaptureShortcuts from "../components/today/CaptureShortcuts";
import DoNextSection from "../components/today/DoNextSection";
import ProgressSection from "../components/today/ProgressSection";
import UpcomingSection from "../components/today/UpcomingSection";

export default function TodayPage() {
  const date = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date());

  return (
    <PageContainer>
      <PageHeader title="Today" description={date} />

      <div className="space-y-8">
        <CaptureShortcuts />

        <div className="grid gap-8 lg:grid-cols-3">
          <DoNextSection className="lg:col-span-2" />
          <ProgressSection />
        </div>

        <UpcomingSection />
      </div>
    </PageContainer>
  );
}
