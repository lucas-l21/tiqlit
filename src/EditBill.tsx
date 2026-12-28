import { useState } from 'react';
import type { Bill, BillEdit, Person } from '../shared/types.ts';
import { api } from './api.ts';
import { LineEditor, readLines, toLine } from './LineEditor.tsx';
import { Avatar, confirmAction, toast, TopBar } from './ui.tsx';

export function EditBill({ bill, onSaved, onClose }: { bill: Bill; onSaved: (bill: Bill) => void; onClose: () => void }) {
  // Punto de partida: solo se envía lo que cambie respecto a esto.
  const [original] = useState(bill);
  const [title, setTitle] = useState(bill.title);
  const [lines, setLines] = useState(() => bill.items.map(toLine));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
    if (!(await confirmAction(`¿Quitar a ${p.name}?`, marked ? 'Lo que tenía marcado quedará sin marcar.' : 'Saldrá de esta cuenta.', 'Quitar'))) return;
    try {
      onSaved(await api.removePerson(bill.id, p.id));
    } catch (err) { toast((err as Error).message, true); }
  }

  return (
    <form className="task" onSubmit={save}>
      <TopBar title="Editar la cuenta" back={`/t/${bill.id}`} />
      <p className="soft">Lo que ya esté marcado se conserva.</p>
      <div className="card fields"><label>Sitio<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label></div>
      <LineEditor lines={lines} onChange={setLines} />
      <section aria-labelledby="edit-people">
        <h2 id="edit-people">Personas</h2>
        <ul className="card list">
          {bill.people.map((p) => (
            <li key={p.id} className="row">
              <Avatar name={p.name} /><span className="grow"><b>{p.name}</b>{p.id === bill.payerId && <small>Pagó la cuenta</small>}</span>
              {p.id !== bill.payerId && <button type="button" className="button quiet small" aria-label={`Quitar a ${p.name}`} onClick={() => removePerson(p)}>Quitar</button>}
            </li>
          ))}
        </ul>
      </section>
      <div className="dock">
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
      </div>
    </form>
  );
}
