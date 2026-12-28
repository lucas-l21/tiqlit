import { Check, Send } from 'lucide-react';
import { owedBy } from '../shared/balance.ts';
import { formatCents } from '../shared/money.ts';
import type { Split } from '../shared/split.ts';
import type { Bill, Person } from '../shared/types.ts';
import { Avatar, confirmAction } from './ui.tsx';

export function Settlement({ bill, split, toCollect, ink, onPayer, onPaid, onShare }: {
  bill: Bill; split: Split; toCollect: number; ink: Map<number, string>;
  onPayer: (personId: number) => void; onPaid: (personId: number, paid: boolean) => void; onShare: (() => void) | null;
}) {
  const anyPaid = bill.people.some((p) => p.paid !== null);
  const collected = bill.people.reduce((sum, p) => sum + (p.paid ?? 0), 0);
  const changePayer = async (next: number) => {
    if (!anyPaid || await confirmAction('¿Cambiar quién ha pagado?', 'Se borrarán los pagos marcados, porque eran para otra persona.', 'Cambiar y borrar pagos')) onPayer(next);
  };
  return (
    <section className="card settlement" aria-labelledby="settlement">
      <h2 id="settlement">Reparto</h2>
      <label className="payer"><span>Ha pagado la cuenta</span>
        <select value={bill.payerId ?? ''} onChange={(e) => void changePayer(Number(e.target.value))}>
          {bill.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <ul>
        {bill.people.map((p) => {
          const left = owedBy(bill, split, p);
          const settled = p.paid !== null && left === 0;
          return (
            <li key={p.id} className="row">
              <Avatar name={p.name} color={ink.get(p.id)} />
              <span className="grow"><b>{p.name}</b><small>{note(p, p.id === bill.payerId, left)}</small></span>
              <b className="money">{formatCents(split.totals.get(p.id)!)}</b>
              {p.id !== bill.payerId && (p.paid !== null || left > 0) ? (
                <button className="pay" aria-pressed={settled}
                  aria-label={settled ? `Desmarcar el pago de ${p.name}` : `Marcar que ${p.name} ha pagado`}
                  onClick={() => onPaid(p.id, !settled)}>{settled ? <><Check />Pagado</> : 'Marcar pago'}</button>
              ) : <span className="pay-gap" />}
            </li>
          );
        })}
      </ul>
      {split.pending !== 0 && <p className="notice">Quedan <b className="money">{formatCents(split.pending)}</b> sin marcar.</p>}
      {(toCollect > 0 || anyPaid) && (
        <div className="progress" role="status">
          <span>{toCollect > 0 ? <>Faltan por cobrar <b className="money">{formatCents(toCollect)}</b></> : split.pending === 0 ? 'Todo cobrado. Cuenta cerrada.' : 'Lo marcado está cobrado.'}</span>
          <span className="track" aria-hidden="true"><span style={{ width: `${(100 * collected) / Math.max(1, collected + toCollect)}%` }} /></span>
        </div>
      )}
      {onShare && <button className="button" onClick={onShare}><Send />Enviar resumen para el Bizum</button>}
      <p className="fine">Quien tenga el enlace puede ver y cambiar esta cuenta. Se borra sola a los 30 días.</p>
    </section>
  );
}

/** Avisa si la cuenta ha cambiado después de que alguien pagara. */
function note(p: Person, isPayer: boolean, left: number) {
  if (isPayer) return 'Pagó todo';
  if (p.paid === null || left === 0) return null;
  return `Pagó ${formatCents(p.paid)}, ${left > 0 ? `faltan ${formatCents(left)}` : `sobran ${formatCents(-left)}`}`;
}
