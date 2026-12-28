import { useEffect, useRef } from 'react';

export type Question = { guest: string; username: string; self: boolean; answer: (same: boolean | null) => void };

/** Pregunta si un invitado y un usuario con el mismo nombre son la misma persona. */
export function SamePerson({ guest, username, self, answer }: Question) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} aria-labelledby="same-title" onCancel={(e) => { e.preventDefault(); answer(null); }}>
      <h2 id="same-title">Ya hay alguien que se llama {guest}</h2>
      <p>{self ? '¿Eres tú?' : `¿Es @${username}?`} Si es la misma persona, se conserva lo que tenga marcado.</p>
      <button className="button primary" onClick={() => answer(true)}>{self ? 'Sí, soy yo' : 'Sí, es la misma persona'}</button>
      <button className="button" onClick={() => answer(false)}>{self ? 'No, soy otra persona' : 'No, es otra persona'}</button>
      <button className="link" onClick={() => answer(null)}>Cancelar</button>
    </dialog>
  );
}
