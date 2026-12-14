import { useEffect, useRef, useState } from "react";
import { ListTodo, Plus, Sparkles } from "lucide-react";
import AIOrganiser from "../components/ai-assistant/AIOrganiser";
import CalendarView from "../components/planner/CalendarView";
import ScheduleDialog from "../components/planner/ScheduleDialog";
import { byStart, dateKey, localDate } from "../components/planner/calendarDates";
import { Feedback } from "../components/ui/Feedback";
import { PageContainer, PageHeader } from "../components/ui/Page";
import { Button, Card } from "../components/ui/Primitives";
import TasksPanel from "../components/workspace/TasksPanel";

const desktop = "(min-width: 1152px)";

function useDefaultView() {
  const [view, setView] = useState(() => window.matchMedia?.(desktop).matches ? "Week" : "Day");
  useEffect(() => {
    const media = window.matchMedia?.(desktop);
    const change = () => setView(media.matches ? "Week" : "Day");
    media?.addEventListener("change", change);
    return () => media?.removeEventListener("change", change);
  }, []);
  return view;
}

export default function PlannerPage() {
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const defaultView = useDefaultView();
  const [preferredView, setPreferredView] = useState(null);
  const [editor, setEditor] = useState(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const focusFallback = useRef(null);

  function openEditor(draft) {
    focusFallback.current = document.activeElement;
    setNotice("");
    setEditor(draft);
  }

  function onSaved(result) {
    if (result.action === "delete") {
      setNotice("Calendar block deleted.");
    } else {
      setCurrentDate(localDate(result.date));
      setNotice(result.action === "create" ? "Calendar block added." : "Calendar block updated.");
    }
    const trigger = focusFallback.current;
    if (trigger) requestAnimationFrame(() => {
      if (!trigger.isConnected) document.getElementById("calendar-add-block")?.focus();
    });
  }

  function onPlanSaved(items) {
    setCurrentDate(localDate([...items].sort(byStart)[0].date));
    setNotice(`${items.length} ${items.length === 1 ? "block" : "blocks"} added to your calendar.`);
  }

  return (
    <PageContainer width="wide">
      <PageHeader title="Calendar" actions={(
        <nav aria-label="Planner tools" className="flex flex-wrap gap-1 sm:gap-2">
          <Button id="calendar-add-block" className="max-sm:gap-1 max-sm:px-2" onClick={() => openEditor({ date: dateKey(currentDate) })}>
            <Plus size={17} aria-hidden="true" /> Add block
          </Button>
          <Button variant="secondary" className="max-sm:gap-1 max-sm:px-2" onClick={() => { setNotice(""); setAiOpen(true); }}>
            <Sparkles size={17} aria-hidden="true" /> Plan with AI
          </Button>
          <Button variant="ghost" className="max-sm:px-0" aria-label="Tasks panel" aria-expanded={tasksOpen} aria-controls="calendar-task-panel" onClick={() => setTasksOpen(!tasksOpen)}>
            <ListTodo size={17} aria-hidden="true" /> <span className="hidden sm:inline">Tasks panel</span>
          </Button>
        </nav>
      )} />
      <div id="calendar-task-panel" hidden={!tasksOpen}>
        {tasksOpen && (
          <Card className="mb-4 h-[min(32rem,65dvh)] min-h-64 min-w-0 overflow-hidden">
            <TasksPanel onScheduleSaved={onSaved} />
          </Card>
        )}
      </div>
      {notice && <div className="mb-4"><Feedback tone="success">{notice}</Feedback></div>}
      <CalendarView currentDate={currentDate} setCurrentDate={setCurrentDate}
        view={preferredView ?? defaultView} setView={setPreferredView}
        onEdit={(block) => openEditor({ block })} onAdd={(date) => openEditor({ date })} />
      <ScheduleDialog open={Boolean(editor)} block={editor?.block} date={editor?.date}
        onClose={() => {
          focusFallback.current = null;
          setEditor(null);
        }} onSaved={onSaved} />
      <AIOrganiser open={aiOpen} onClose={() => setAiOpen(false)} onSaved={onPlanSaved} />
    </PageContainer>
  );
}
