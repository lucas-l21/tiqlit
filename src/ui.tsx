import { ChevronLeft, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { goBack } from './router.tsx';

export function Avatar({ name, color }: { name: string; color?: string }) {
  return <span className="avatar" style={color ? { background: color, color: '#1d2421' } : undefined} aria-hidden="true">{[...name][0]?.toUpperCase()}</span>;
}

export function TopBar({ title, back, children }: { title: string; back: string; children?: React.ReactNode }) {
  return (
    <header className="topbar">
      <button type="button" className="icon-button" aria-label="Volver" onClick={() => goBack(back)}><ChevronLeft /></button>
      <h1>{title}</h1>
      <div className="topbar-actions">{children}</div>
    </header>
  );
}

export function Empty({ icon, title, children }: { icon: React.ReactNode; title: string; children?: React.ReactNode }) {
  return <div className="empty">{icon}<h2>{title}</h2>{children}</div>;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const node = dialog.current!;
    node.showModal();
    // Al cerrar, el foco vuelve al botón que abrió el diálogo.
    return () => { node.close(); opener?.focus({ preventScroll: true }); };
  }, []);
  return (
    <dialog ref={dialog} aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === dialog.current) onClose(); }}>
      <div className="modal">
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}><X /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

type Option<T> = { label: string; value: T; kind?: 'primary' | 'danger' };
type Question = { title: string; body: string; options: Option<unknown>[]; answer: (value: unknown) => void };
type Toast = { text: string; error: boolean };

let showQuestion: (q: Question | null) => void = () => {};
let showToast: (t: Toast) => void = () => {};

/** Pregunta con los botones de la app. Cerrar sin elegir devuelve null. */
export const ask = <T,>(title: string, body: string, options: Option<T>[]) =>
  new Promise<T | null>((resolve) => showQuestion({
    title, body, options, answer: (value) => { showQuestion(null); resolve(value as T | null); },
  }));
export const confirmAction = async (title: string, body: string, label: string) =>
  (await ask(title, body, [{ label, value: true, kind: 'danger' }, { label: 'Cancelar', value: false }])) === true;
export const toast = (text: string, error = false) => showToast({ text, error });

export function Overlays() {
  const [question, setQuestion] = useState<Question | null>(null);
  const [message, setMessage] = useState<Toast | null>(null);
  useEffect(() => { showQuestion = setQuestion; showToast = setMessage; }, []);
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), message.error ? 6000 : 2500);
    return () => clearTimeout(t);
  }, [message]);
  return (
    <>
      {question && (
        <Modal key={question.title} title={question.title} onClose={() => question.answer(null)}>
          <p>{question.body}</p>
          <div className="modal-actions">
            {question.options.map((o) => (
              <button key={o.label} className={`button ${o.kind ?? ''}`} onClick={() => question.answer(o.value)}>{o.label}</button>
            ))}
          </div>
        </Modal>
      )}
      <div className="toasts" role="status">{message && <p className={message.error ? 'toast bad' : 'toast'}>{message.text}</p>}</div>
    </>
  );
}
