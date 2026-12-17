import { useEffect, useRef, type ReactNode } from 'react';

/** Native modal <dialog>: focus trap and Esc come from the platform. Mounting it opens it; `onClose` fires on Esc, backdrop click or close(). */
export function Dialog({ label, onClose, children, className = '' }: { label: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); };
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={label} className={className} onClose={() => { if (!ref.current?.open) onClose(); }} onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}>
      {children}
    </dialog>
  );
}
