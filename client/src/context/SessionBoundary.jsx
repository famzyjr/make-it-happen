import { ScheduleProvider } from "./ScheduleContext";
import { TaskProvider } from "./TaskContext";
import { useAuth } from "./AuthContext";

export default function SessionBoundary({ children }) {
  const { session } = useAuth();

  if (!session) return null;

  return (
    <TaskProvider key={session.id}>
      <ScheduleProvider>{children}</ScheduleProvider>
    </TaskProvider>
  );
}
