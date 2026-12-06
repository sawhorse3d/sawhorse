// A small naming dialog (Make Component): a title, a text field, OK and Cancel. Enter is
// OK, Esc is Cancel. Shown over the viewport, in the import report's style. Modal since #120
// (src/components/Modal.tsx): the page behind takes no clicks or keys while it is up, the
// focus stays inside it and goes back where it was when it closes.
import { useState } from "react";
import { Modal } from "./Modal";

export interface NameRequest {
  title: string;
  label: string;
  value: string;
  ok: string;
  onOk: (name: string) => void;
  /** Closed without a name: Cancel, Escape, or the platform closing the dialog. */
  onCancel?: () => void;
}

export function NameDialog({ req, onClose }: { req: NameRequest; onClose: () => void }) {
  const [v, setV] = useState(req.value);
  const ok = () => {
    const name = v.trim();
    if (!name) return;
    onClose();
    req.onOk(name);
  };
  const cancel = () => {
    onClose();
    req.onCancel?.();
  };
  return (
    <Modal className="name-dialog" label={req.title} onCancel={cancel}>
      <header>
        <b>{req.title}</b>
      </header>
      <label>
        <span>{req.label}</span>
        <input
          data-autofocus=""
          value={v}
          maxLength={64}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setV(e.currentTarget.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") ok();
            if (e.key === "Escape") cancel();
          }}
        />
      </label>
      <div className="btnrow">
        <button type="button" className="btn primary" disabled={!v.trim()} onClick={ok}>
          {req.ok}
        </button>
        <button type="button" className="btn" onClick={cancel}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
