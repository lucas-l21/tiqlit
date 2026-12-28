import { Minus, Plus, UsersRound } from 'lucide-react';
import { formatCents } from '../shared/money.ts';
import type { Item, Person } from '../shared/types.ts';

export function ItemRow(props: {
  item: Item; people: Person[]; me: Person; ink: Map<number, string>;
  onClaim: (weight: number) => void; onShared: (shared: boolean) => void;
}) {
  const { item, people, me, ink } = props;
  const mine = item.claims.find((c) => c.personId === me.id)?.weight ?? 0;
  const claimed = item.claims.reduce((s, c) => s + c.weight, 0);
  const marks = item.shared ? people.map((p) => ({ personId: p.id, weight: 1 })) : item.claims;
  const width = item.shared ? 1 : Math.min(1, claimed / item.qty);
  const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? '';

  // Un trazo de subrayador por persona, proporcional a lo que se lleva.
  const parts = marks.reduce((s, m) => s + m.weight, 0);
  let at = 0;
  const stops = marks.map((m) => {
    const from = (at / parts) * 100;
    at += m.weight;
    return `${ink.get(m.personId)} ${from}% ${(at / parts) * 100}%`;
  });

  const status = item.shared
    ? `Entre ${people.length}`
    : item.claims.length
      ? item.claims.map((c) => nameOf(c.personId) + (c.weight > 1 || item.qty > 1 ? ` ×${c.weight}` : '')).join(', ')
      : 'Sin marcar';
  const free = !item.shared && claimed > 0 && claimed < item.qty ? ` · ${item.qty - claimed} sin marcar` : '';

  return (
    <li>
      <button className="line" aria-pressed={item.shared || mine > 0} disabled={item.shared} onClick={() => props.onClaim(mine ? 0 : 1)}>
        <span className="qty">{item.qty}</span>
        <span className="dish">
          <span className="marker" style={{
            backgroundImage: stops.length ? `linear-gradient(90deg, ${stops.join(', ')})` : 'none',
            backgroundSize: `${width * 100}% 100%`,
          }}>{item.name}</span>
          <span className="status">{status}{free}</span>
        </span>
        <span className="price">{formatCents(item.cents)}</span>
      </button>
      <div className="line-foot">
        {!item.shared && mine > 0 && (
          <span className="stepper">
            <button aria-label={`Una menos de ${item.name}`} onClick={() => props.onClaim(mine - 1)}><Minus /></button>
            <output aria-label={`Tus partes de ${item.name}`}>{mine}</output>
            <button aria-label={`Una más de ${item.name}`} disabled={mine >= 99} onClick={() => props.onClaim(mine + 1)}><Plus /></button>
          </span>
        )}
        <button className="center" aria-pressed={item.shared} aria-label={`${item.name} al centro`} onClick={() => props.onShared(!item.shared)}><UsersRound />Al centro</button>
      </div>
    </li>
  );
}
