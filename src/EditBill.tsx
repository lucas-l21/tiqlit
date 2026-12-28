import { useEffect, useRef, useState } from 'react';
import type { Bill, BillEdit, Person } from '../shared/types.ts';
import { api } from './api.ts';
import { LineEditor, readLines, toLine } from './LineEditor.tsx';

export function EditBill({ bill, onSaved, onClose }: { bill: Bill; onSaved: (bill: Bill) => void; onClose: () => void }) {
  // Punto de partida: solo se envía lo que cambie respecto a esto.
  const [original] = useState(bill);
  const [title, setTitle] = useState(bill.title);
  const [lines, setLines] = useState(() => bill.items.map(toLine));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); window.scrollTo(0, 0); }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const read = readLines(lines);
    if ('error' in read) return setError(read.error);
    const kept = new Set(read.items.map((i) => i.id));
    const edit: BillEdit = {
      title: title.trim() && title.trim() !== original.title ? title.trim() : undefined,
      add: read.items.filter((i) => i.id === undefined),
      update: read.items.flatMap((i) => {
        const old = original.items.find((o) => o.id === i.id);
        return old && (old.name !== i.name || old.qty !== i.qty || old.cents !== i.cents) ? [{ ...i, id: old.id }] : [];
      }),
      remove: original.items.filter((o) => !kept.has(o.id)).map((o) => o.id),
    };
    setSaving(true);
    try {
      onSaved(await api.edit(bill.id, edit));
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  async function removePerson(p: Person) {
    const marked = bill.items.some((i) => i.claims.some((c) => c.personId === p.id));
    if (!confirm(`¿Quitar a ${p.name}?${marked ? ' Lo que tenía marcado quedará sin marcar.' : ''}`)) return;
    try {
      onSaved(await api.removePerson(bill.id, p.id));
      setError(null);
    } catch (err) { setError((err as Error).message); }
  }

  return (
    <form className="review" onSubmit={save}>
      <h1 ref={heading} tabIndex={-1}>Editar la cuenta</h1>
      <p className="lead">Lo que ya esté marcado se conserva.</p>
      <div className="fields">
        <label>Sitio<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
      </div>
      <LineEditor lines={lines} onChange={setLines} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
      <button type="button" className="button" onClick={onClose}>Volver sin guardar</button>

      <section aria-labelledby="edit-people">
        <h2 id="edit-people">Personas</h2>
        <ul className="rows">
          {bill.people.map((p) => (
            <li key={p.id}>
              <span>{p.name}</span>
              {p.id === bill.payerId
                ? <small>Pagó la cuenta</small>
                : <button type="button" className="link" aria-label={`Quitar a ${p.name}`} onClick={() => removePerson(p)}>Quitar</button>}
            </li>
          ))}
        </ul>
      </section>
    </form>
  );
}
