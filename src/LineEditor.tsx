import { centsToInput, formatCents, parseCents } from '../shared/money.ts';
import { Plus, X } from 'lucide-react';
import type { NewItem } from '../shared/types.ts';

/** Una línea tal como se escribe; `id` si ya existe en la cuenta. */
export type Line = { key: number; id?: number; name: string; qty: string; price: string };

let nextKey = 0;
export const blankLine = (): Line => ({ key: nextKey++, name: '', qty: '1', price: '' });
export const toLine = (item: NewItem & { id?: number }): Line => ({
  key: nextKey++, id: item.id, name: item.name, qty: String(item.qty), price: centsToInput(item.cents),
});

/** Devuelve los platos listos para guardar o el primer problema que haya. */
export function readLines(lines: Line[]): { error: string } | { items: (NewItem & { id?: number })[] } {
  const items = [];
  for (const l of lines) {
    if (!l.name.trim() && !l.price.trim()) continue;
    const cents = parseCents(l.price);
    const qty = Number(l.qty);
    if (!l.name.trim()) return { error: 'Hay un importe sin nombre de plato.' };
    if (cents === null) return { error: `Revisa el importe de «${l.name}».` };
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) return { error: `Revisa la cantidad de «${l.name}».` };
    items.push({ id: l.id, name: l.name.trim(), qty, cents });
  }
  return items.length ? { items } : { error: 'Añade al menos un plato con su importe.' };
}

export const sumLines = (lines: Line[]) => lines.reduce((s, l) => s + (parseCents(l.price) ?? 0), 0);

export function LineEditor(props: { lines: Line[]; onChange: (change: (all: Line[]) => Line[]) => void; children?: React.ReactNode }) {
  const { lines, onChange } = props;
  const update = (key: number, change: Partial<Line>) => onChange((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));
  return (
    <div className="paper">
      <div className="edit-row edit-head" aria-hidden="true"><span>Ud.</span><span>Plato</span><span>Importe</span><span /></div>
      {lines.map((l, i) => (
        <div className="edit-row" key={l.key}>
          <input aria-label={`Unidades, línea ${i + 1}`} inputMode="numeric" value={l.qty} maxLength={2}
            onChange={(e) => update(l.key, { qty: e.target.value })} />
          <textarea aria-label={`Plato, línea ${i + 1}`} rows={1} value={l.name} maxLength={80} placeholder="Plato"
            onChange={(e) => update(l.key, { name: e.target.value.replace(/\n/g, ' ') })} />
          <input aria-label={`Importe total, línea ${i + 1}`} inputMode="decimal" value={l.price} placeholder="0,00"
            aria-invalid={l.price !== '' && parseCents(l.price) === null}
            onChange={(e) => update(l.key, { price: e.target.value })} />
          <button type="button" className="remove" aria-label={`Quitar ${l.name || `línea ${i + 1}`}`}
            onClick={() => onChange((all) => all.filter((x) => x.key !== l.key))}><X /></button>
        </div>
      ))}
      <button type="button" className="add-line" onClick={() => onChange((all) => [...all, blankLine()])}><Plus />Añadir plato</button>
      <div className="sum"><span>Suma</span><strong>{formatCents(sumLines(lines))}</strong></div>
      {props.children}
    </div>
  );
}
