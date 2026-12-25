import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";
export function Modal({
  detail,
  title,
  close,
  children,
}: {
  detail?: boolean;
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={detail ? "study-dialog" : undefined}
      onCancel={close}
      aria-label={title}
    >
      {detail ? (
        children
      ) : (
        <>
          <div className="row modalTitle">
            <h2 className="grow">{title}</h2>
            <button onClick={close} aria-label="Cerrar">
              <X />
            </button>
          </div>
          <div className="body">{children}</div>
        </>
      )}
    </dialog>
  );
}
