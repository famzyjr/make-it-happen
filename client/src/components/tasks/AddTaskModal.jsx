import { useState } from "react";
import Modal from "../ui/Modal";
import TaskForm from "./TaskForm";

export default function AddTaskModal({ isOpen, onClose, onSubmit, initialData }) {
  const [pending, setPending] = useState(false);

  async function handleSubmit(values) {
    setPending(true);
    try {
      await onSubmit(values);
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open={isOpen}
      title={initialData ? "Edit task" : "Create a new task"}
      onClose={onClose}
      closeLabel="Close task form"
      pending={pending}
    >
      <TaskForm
        key={initialData?.id || "new-task"}
        initialData={initialData}
        onSubmit={handleSubmit}
        onCancel={onClose}
      />
    </Modal>
  );
}
