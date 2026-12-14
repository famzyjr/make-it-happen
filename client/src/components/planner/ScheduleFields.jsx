import { FormControl } from "../ui/Primitives";

export default function ScheduleFields({ value, onChange, tasks, saved = false, initialFocus = false }) {
  const setField = (field) => (event) => onChange({ ...value, [field]: event.target.value });
  const linkedTask = tasks.find((task) => task.id === value.taskId);
  const unavailableLink = value.taskId && !linkedTask;

  function changeTask(event) {
    const taskId = event.target.value || null;
    const task = tasks.find((item) => item.id === taskId);
    onChange({
      ...value,
      taskId,
      title: value.title || task?.title || "",
    });
  }

  return (
    <div className="grid min-w-0 gap-3">
      <FormControl as="select" label="Linked task" value={value.taskId ?? ""} onChange={changeTask}
        hint={saved && linkedTask ? `Shown on the calendar as “${linkedTask.title}”.` : undefined}>
        <option value="">Standalone event</option>
        {unavailableLink && <option value={value.taskId}>Current link (task unavailable)</option>}
        {tasks.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}
      </FormControl>
      <FormControl label={saved ? "Saved title" : "Title"} required minLength={2} maxLength={100}
        value={value.title} onChange={setField("title")} data-initial-focus={initialFocus ? "" : undefined} />
      <FormControl label="Date" type="date" required min="0001-01-01" max="9999-12-31"
        className="min-w-0" value={value.date} onChange={setField("date")} />
      <div className="grid min-w-0 grid-cols-2 gap-3">
        <FormControl label="Start time" type="time" required className="min-w-0"
          value={value.startTime} onChange={setField("startTime")} />
        <FormControl label="End time" type="time" required className="min-w-0"
          value={value.endTime} onChange={setField("endTime")} />
      </div>
      <FormControl label="Category" required maxLength={50}
        value={value.category} onChange={setField("category")} />
    </div>
  );
}
