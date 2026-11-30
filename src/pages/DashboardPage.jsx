
import { useAuth } from "../context/AuthContext";
import DashboardLayout from "../layouts/DashboardLayout";

import WelcomeBanner from "../components/dashboard/WelcomeBanner";
import StatsOverview from "../components/dashboard/StatsOverview";

export default function DashboardPage() {
  const { user } = useAuth();

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <WelcomeBanner user={user} />

        <StatsOverview />
      </div>
    </DashboardLayout>
  );
}