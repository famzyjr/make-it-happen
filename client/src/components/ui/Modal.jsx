import { useId, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "./Primitives";

export default function Modal({ open, title, description, onClose, closeLabel = "Close dialog", pending = false, children }) {
  if (!open) return null;
  return <OpenModal title={title} description={description} onClose={onClose} closeLabel={closeLabel} pending={pending}>{children}</OpenModal>;
}

function OpenModal({ title, description, onClose, closeLabel, pending, children }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const trigger = document.activeElement;
    dialog.showModal();
    dialog.querySelector("[data-initial-focus]")?.focus();

    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="ui-modal"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClick={(event) => {
        if (!pending && event.target === event.currentTarget) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <div className="ui-modal-content">
        <header className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-xl font-bold text-ink wrap-anywhere">{title}</h2>
            {description && <p id={descriptionId} className="ui-description">{description}</p>}
          </div>
          <Button variant="ghost" className="ui-icon-button" aria-label={closeLabel} disabled={pending} onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </Button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({
  open, title, description, onClose, onConfirm, confirmLabel = "Confirm", destructive = false,
}) {
  return (
    <Modal open={open} title={title} description={description} onClose={onClose}>
      <div className="ui-dialog-actions">
        <Button variant="secondary" data-initial-focus onClick={onClose}>Cancel</Button>
        <Button variant={destructive ? "danger" : "primary"} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}
