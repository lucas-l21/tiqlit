import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatCents } from '../shared/money.ts';
import { sameName } from '../shared/names.ts';
import { splitBill } from '../shared/split.ts';
import type { User } from '../shared/account.ts';
import type { Bill, Item, Person } from '../shared/types.ts';
import { api, identity } from './api.ts';
import { EditBill } from './EditBill.tsx';
import { SamePerson, type Question } from './SamePerson.tsx';
import { useFriends, useSession } from './session.tsx';
import { shareText } from './share.ts';

const INKS = ['#ffe04a', '#ff9fc6', '#8edb72', '#86cdfb', '#ffb566', '#c8b0ff', '#6fe0c8', '#e6c79c'];

export function BillPage({ id }: { id: string }) {
  const [bill, setBill] = useState<Bill | null>(null);
  const { me: user, ready } = useSession();
  const [friends] = useFriends();
  const [meId, setMeId] = useState(() => identity.get(id));
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [editing, setEditing] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Las respuestas y los avisos en directo pueden llegar cruzados: gana la revisión más alta.
  const receive = useCallback((next: Bill) => setBill((cur) => (cur && cur.rev > next.rev ? cur : next)), []);

  useEffect(() => {
    let events: EventSource | null = null;
    let closed = false;
    api.get(id).then((first) => {
      if (closed) return;
      receive(first);
      events = new EventSource(`/api/bills/${id}/events`);
      events.onmessage = (e) => { setOnline(true); receive(JSON.parse(e.data) as Bill); };
      events.onopen = () => setOnline(true);
      events.onerror = () => setOnline(false);
    }, (e: Error) => { if (!closed) setError(e.message); });
    return () => { closed = true; events?.close(); };
  }, [id, receive]);

  useEffect(() => { if (bill) document.title = `${bill.title} · tiqlit`; }, [bill?.title]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const split = useMemo(() => (bill ? splitBill(bill.items, bill.people) : null), [bill]);

  if (!bill || !split || !ready) {
    return error
      ? <section className="start"><h1>No encuentro esta cuenta</h1><p className="lead">{error}</p><a className="button primary" href="/">Dividir otra cuenta</a></section>
      : <p className="lead" aria-live="polite">Abriendo la cuenta…</p>;
  }

  const run = async (action: Promise<Bill>) => {
    try { receive(await action); setError(null); } catch (e) { setError((e as Error).message); }
  };
  const choose = (personId: number) => { identity.set(id, personId); setMeId(personId); };
  const enter = async (request: Promise<{ personId: number; bill: Bill }>, become = true) => {
    try {
      const res = await request;
      receive(res.bill);
      if (become) choose(res.personId);
      setError(null);
      return true;
    } catch (e) { setError((e as Error).message); return false; }
  };
  /** Antes de repetir un nombre, pregunta si es el invitado que ya estaba. */
  const addUser = async (who: User, self: boolean) => {
    const guest = bill.people.find((p) => p.userId === null && sameName(p.name, who.name));
    if (!guest) return enter(api.addUser(id, who.id), self);
    const same = await new Promise<boolean | null>((resolve) =>
      setQuestion({ guest: guest.name, username: who.username, self, answer: resolve }));
    setQuestion(null);
    return same === null ? false : enter(api.addUser(id, who.id, same ? guest.id : undefined), self);
  };
  const addAll = async (userIds: number[]) => {
    for (const f of friends?.friends.filter((x) => userIds.includes(x.id)) ?? []) if (!(await addUser(f, false))) break;
  };
  const add = (name: string) => enter(api.addPerson(id, name));
  const share = async (text: string, url?: string) => { if (await shareText(text, url)) setToast('Copiado'); };
  const shareLink = () => share(`Marca lo que has pedido en «${bill.title}»:`, location.href);

  const ink = new Map(bill.people.map((p, i) => [p.id, INKS[i % INKS.length]!]));
  const linked = user ? bill.people.find((p) => p.userId === user.id) : undefined;
  const me = bill.people.find((p) => p.id === meId) ?? linked;
  const canAdd = friends?.friends.filter((f) => !bill.people.some((p) => p.userId === f.id)) ?? [];
  const dialog = question && <SamePerson {...question} />;
  const alert = error && <p className="error" role="alert">{error}</p>;

  if (!me) {
    return (
      <section className="join">
        <h1>{bill.title}</h1>
        <p className="lead">{formatCents(split.total)} a repartir. ¿Quién eres?</p>
        <div className="people">
          {bill.people.map((p) => (
            <button key={p.id} className="person" style={{ '--ink': ink.get(p.id) } as React.CSSProperties}
              onClick={() => (user && p.userId === null ? enter(api.addUser(id, user.id, p.id)) : choose(p.id))}>{p.name}</button>
          ))}
        </div>
        {user && <button className="button primary" onClick={() => addUser(user, true)}>Entrar como {user.name}</button>}
        <AddPerson label="No estoy en la lista" button="Entrar" onAdd={add} />
        {alert}
        {dialog}
      </section>
    );
  }

  if (editing) return <EditBill bill={bill} onSaved={receive} onClose={() => setEditing(false)} />;

  const payer = bill.people.find((p) => p.id === bill.payerId);
  const owes = (p: Person) => (p.id === payer?.id ? 0 : split.totals.get(p.id)! - (p.paid ?? 0));
  const debts = bill.people.filter((p) => owes(p) > 0);
  const toCollect = debts.reduce((sum, p) => sum + owes(p), 0);
  const anyPaid = bill.people.some((p) => p.paid !== null);
  const groups = friends?.groups.map((g) => ({ ...g, missing: g.memberIds.filter((m) => canAdd.some((f) => f.id === m)) }))
    .filter((g) => g.missing.length) ?? [];
  const barLabel = me.id === payer?.id ? `Lo tuyo, ${me.name}`
    : me.paid !== null && owes(me) <= 0 ? `${me.name} ya ha pagado`
    : `${me.name} debe a ${payer?.name ?? 'quien pagó'}`;
  const summary = [
    `${bill.title}: ${formatCents(split.total)}`,
    payer ? `Bizum a ${payer.name}:` : 'Cada uno:',
    ...debts.map((p) => `• ${p.name}: ${formatCents(owes(p))}`),
    ...(split.pending ? [`Faltan por marcar ${formatCents(split.pending)}`] : []),
  ].join('\n');

  return (
    <>
      <div className="bill-head">
        <h1>{bill.title}</h1>
        <button className="button small" onClick={shareLink}>Pasar el enlace</button>
      </div>
      {!online && <p className="check warn" role="status">Sin conexión en directo. Reconectando…</p>}

      <section className="who" aria-labelledby="who">
        <h2 id="who">Marcas como</h2>
        <div className="people">
          {bill.people.map((p) => (
            <button key={p.id} className="person" aria-pressed={p.id === me.id}
              style={{ '--ink': ink.get(p.id) } as React.CSSProperties} onClick={() => choose(p.id)}>{p.name}</button>
          ))}
        </div>
        {canAdd.length > 0 && (
          <details className="add-person">
            <summary>Añadir amigos</summary>
            <div className="people">
              {groups.map((g) => <button key={g.id} className="person group" onClick={() => addAll(g.missing)}>+ {g.name}</button>)}
              {canAdd.map((f) => <button key={f.id} className="person plain" onClick={() => addUser(f, false)}>+ {f.name}</button>)}
            </div>
          </details>
        )}
        {user && !linked && me.userId === null && (
          <button className="link" onClick={() => run(api.link(id, me.id))}>Soy {me.name}: guardar en mis cuentas</button>
        )}
        <details className="add-person">
          <summary>Añadir a alguien sin móvil</summary>
          <AddPerson label="Nombre" button="Añadir" onAdd={add} />
        </details>
      </section>

      <section className="paper" aria-label="Platos">
        <div className="hint"><span>Toca lo que has pedido.</span><button className="link" onClick={() => setEditing(true)}>Editar</button></div>
        <ul className="lines">
          {bill.items.map((item) => (
            <Line key={item.id} item={item} people={bill.people} me={me} ink={ink}
              onClaim={(w) => run(api.setClaim(id, item.id, me.id, w))}
              onShared={(s) => run(api.setShared(id, item.id, s))} />
          ))}
        </ul>
        <div className="sum"><span>Total</span><strong>{formatCents(split.total)}</strong></div>
      </section>

      <section className="accounts" aria-labelledby="accounts">
        <h2 id="accounts">Quién debe cuánto</h2>
        <label className="payer">Ha pagado
          <select value={payer?.id ?? ''} onChange={(e) => {
            const next = Number(e.target.value);
            if (!anyPaid || confirm('Se borrarán los pagos marcados, porque eran para otra persona. ¿Seguir?')) void run(api.setPayer(id, next));
          }}>
            {bill.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <ul>
          {bill.people.map((p) => (
            <li key={p.id}>
              <span className="swatch" style={{ background: ink.get(p.id) }} />
              <span>{p.name}<small className="under">{payNote(p, p.id === payer?.id, owes(p))}</small></span>
              <strong>{formatCents(split.totals.get(p.id)!)}</strong>
              {p.id !== payer?.id && (p.paid !== null || owes(p) > 0) && (
                <button className="pay" aria-pressed={p.paid !== null && owes(p) === 0}
                  aria-label={p.paid !== null && owes(p) === 0 ? `Desmarcar el pago de ${p.name}` : `Marcar que ${p.name} ha pagado`}
                  onClick={() => run(api.setPaid(id, p.id, !(p.paid !== null && owes(p) === 0)))}>
                  {p.paid !== null && owes(p) === 0 ? '✓ Pagado' : 'Marcar pago'}
                </button>
              )}
            </li>
          ))}
          {split.pending !== 0 && (
            <li className="pending"><span className="swatch" /><span>Sin marcar</span><strong>{formatCents(split.pending)}</strong></li>
          )}
        </ul>
        <p role="status">
          {toCollect > 0
            ? <>Faltan por cobrar <strong>{formatCents(toCollect)}</strong></>
            : split.pending === 0 && anyPaid && 'Todo cobrado. Cuenta cerrada.'}
        </p>
        {debts.length > 0 && <button className="button" onClick={() => share(summary)}>Enviar el resumen para el Bizum</button>}
        <p className="fine">Quien tenga el enlace puede ver y cambiar esta cuenta. Se borra sola a los 30 días.</p>
      </section>

      <div className="bar">
        {alert}
        <div>
          <span>{barLabel}</span>
          <strong aria-live="polite">{formatCents(me.id === payer?.id || owes(me) <= 0 ? split.totals.get(me.id)! : owes(me))}</strong>
        </div>
      </div>
      {dialog}
      {toast && <p className="toast" role="status">{toast}</p>}
    </>
  );
}

/** Avisa si la cuenta ha cambiado después de que alguien pagara. */
function payNote(p: Person, isPayer: boolean, left: number) {
  if (isPayer) return 'Pagó la cuenta';
  if (p.paid === null || left === 0) return null;
  return `Pagó ${formatCents(p.paid)}: ${left > 0 ? `faltan ${formatCents(left)}` : `sobran ${formatCents(-left)}`}`;
}

function AddPerson({ label, button, onAdd }: { label: string; button: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('');
  return (
    <form className="add-form" onSubmit={async (e) => { e.preventDefault(); if (await onAdd(name)) setName(''); }}>
      <label>{label}<input required value={name} maxLength={30} placeholder="Nombre" onChange={(e) => setName(e.target.value)} /></label>
      <button className="button">{button}</button>
    </form>
  );
}

function Line(props: {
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
    ? `Al centro, entre ${people.length}`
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
        </span>
        <span className="price">{formatCents(item.cents)}</span>
      </button>
      <div className="line-foot">
        <span className="status">{status}{free}</span>
        {!item.shared && mine > 0 && (
          <span className="stepper">
            <button aria-label={`Una menos de ${item.name}`} onClick={() => props.onClaim(mine - 1)}>−</button>
            <output aria-label={`Tus partes de ${item.name}`}>{mine}</output>
            <button aria-label={`Una más de ${item.name}`} disabled={mine >= 99} onClick={() => props.onClaim(mine + 1)}>+</button>
          </span>
        )}
        <button className="center" aria-pressed={item.shared} aria-label={`${item.name} al centro`} onClick={() => props.onShared(!item.shared)}>Al centro</button>
      </div>
    </li>
  );
}
