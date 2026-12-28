import { Pencil, Share2, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { User } from '../shared/account.ts';
import { owedBy, summarize } from '../shared/balance.ts';
import { formatCents } from '../shared/money.ts';
import { sameName } from '../shared/names.ts';
import type { Bill } from '../shared/types.ts';
import { AddPeople, NameForm } from './AddPeople.tsx';
import { api, identity } from './api.ts';
import { EditBill } from './EditBill.tsx';
import { ItemRow } from './ItemRow.tsx';
import { goBack, navigate } from './router.tsx';
import { signInHref, useFriends, useSession } from './session.tsx';
import { Settlement } from './Settlement.tsx';
import { shareText } from './share.ts';
import { ask, Avatar, Empty, toast, TopBar } from './ui.tsx';

const INKS = ['#ffe04a', '#ff9fc6', '#8edb72', '#86cdfb', '#ffb566', '#c8b0ff', '#6fe0c8', '#e6c79c'];

export function BillPage({ id, editing }: { id: string; editing: boolean }) {
  const [bill, setBill] = useState<Bill | null>(null);
  const { me: user, ready } = useSession();
  const [friends] = useFriends();
  const [meId, setMeId] = useState(() => identity.get(id));
  const [missing, setMissing] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [view, setView] = useState<'items' | 'split'>('items');
  const [adding, setAdding] = useState(false);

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
    }, (e: Error) => { if (!closed) setMissing(e.message); });
    return () => { closed = true; events?.close(); };
  }, [id, receive]);

  useEffect(() => {
    if (bill) document.title = `${bill.title} · tiqlit`;
    return () => { document.title = 'tiqlit'; };
  }, [bill?.title]);

  if (missing) {
    return <><TopBar title="Cuenta" back="/" /><Empty icon={null} title="No podemos abrir esta cuenta"><p className="soft">{missing}</p><a className="button primary" href="/">Ir al inicio</a></Empty></>;
  }
  if (!bill || !ready) return <><TopBar title="" back="/" /><p className="soft" aria-live="polite">Abriendo la cuenta…</p></>;

  const run = async (action: Promise<Bill>) => {
    try { receive(await action); } catch (e) { toast((e as Error).message, true); }
  };
  const choose = (personId: number) => { identity.set(id, personId); setMeId(personId); };
  const enter = async (request: Promise<{ personId: number; bill: Bill }>, become: boolean) => {
    try {
      const res = await request;
      receive(res.bill);
      if (become) choose(res.personId);
      return true;
    } catch (e) { toast((e as Error).message, true); return false; }
  };
  /** Antes de repetir un nombre, pregunta si es el invitado que ya estaba. */
  const addUser = async (who: User, self: boolean) => {
    const guest = bill.people.find((p) => p.userId === null && sameName(p.name, who.name));
    if (!guest) return enter(api.addUser(id, who.id), self);
    const same = await ask(
      `Ya hay alguien que se llama ${guest.name}`,
      `${self ? '¿Eres tú?' : `¿Es @${who.username}?`} Si es la misma persona, se conserva lo que tenga marcado.`,
      [
        { label: self ? 'Sí, soy yo' : 'Sí, es la misma persona', value: true, kind: 'primary' },
        { label: self ? 'No, soy otra persona' : 'No, es otra persona', value: false },
      ],
    );
    return same === null ? false : enter(api.addUser(id, who.id, same ? guest.id : undefined), self);
  };
  const share = async (text: string, url?: string) => { if (await shareText(text, url)) toast('Copiado'); };
  const shareLink = () => share(`Marca lo que has pedido en «${bill.title}»:`, `${location.origin}/t/${id}`);

  const { split, debtors, toCollect } = summarize(bill);
  const ink = new Map(bill.people.map((p, i) => [p.id, INKS[i % INKS.length]!]));
  const linked = user ? bill.people.find((p) => p.userId === user.id) : undefined;
  const me = bill.people.find((p) => p.id === meId) ?? linked;

  if (!me) {
    return (
      <div className="narrow">
        <TopBar title={bill.title} back="/" />
        <p className="soft">{formatCents(split.total)} a repartir</p>
        <section aria-labelledby="who-are-you">
          <h2 id="who-are-you">¿Quién eres?</h2>
          <ul className="card list">
            {bill.people.map((p) => (
              <li key={p.id}><button className="row" onClick={() => (user && p.userId === null ? enter(api.addUser(id, user.id, p.id), true) : choose(p.id))}>
                <Avatar name={p.name} color={ink.get(p.id)} /><span className="grow"><b>{p.name}</b></span>
              </button></li>
            ))}
          </ul>
        </section>
        <section className="card stack">
          {user && <button className="button primary" onClick={() => addUser(user, true)}>Entrar como {user.name}</button>}
          <NameForm label={user ? 'O con otro nombre' : 'No estoy en la lista'} button="Entrar" onAdd={(name) => enter(api.addPerson(id, name), true)} />
        </section>
        {!user && <p className="fine">No hace falta cuenta. Si ya tienes una, <a href={signInHref()}>entra aquí</a>.</p>}
      </div>
    );
  }
  if (editing) return <EditBill bill={bill} onSaved={receive} onClose={() => goBack(`/t/${id}`)} />;

  const payer = bill.people.find((p) => p.id === bill.payerId);
  const left = owedBy(bill, split, me);
  const isPayer = me.id === payer?.id;
  const [mineLabel, mineCents] = isPayer ? ['Tu parte', split.totals.get(me.id)!]
    : me.paid !== null && left <= 0 ? ['Ya has pagado', me.paid]
    : [`Debes a ${payer?.name ?? 'quien pagó'}`, left];
  const summary = [
    `${bill.title}: ${formatCents(split.total)}`,
    payer ? `Bizum a ${payer.name}:` : 'Cada uno:',
    ...debtors.map((p) => `• ${p.name}: ${formatCents(owedBy(bill, split, p))}`),
    ...(split.pending ? [`Faltan por marcar ${formatCents(split.pending)}`] : []),
  ].join('\n');

  return (
    <div className="bill" data-view={view}>
      <TopBar title={bill.title} back="/">
        <button className="icon-button" aria-label="Editar la cuenta" onClick={() => navigate(`/t/${id}/editar`)}><Pencil /></button>
        <button className="button small share" aria-label="Compartir" onClick={shareLink}><Share2 /><span>Compartir</span></button>
      </TopBar>
      {!online && <p className="notice" role="status">Sin conexión en directo. Reconectando…</p>}

      <div className="segmented" role="group" aria-label="Vista">
        <button aria-pressed={view === 'items'} onClick={() => setView('items')}>Platos</button>
        <button aria-pressed={view === 'split'} onClick={() => setView('split')}>Reparto</button>
      </div>

      <div className="pane-items">
        <section aria-labelledby="who">
          <h2 id="who" className="label">Marcando como</h2>
          <div className="people">
            {bill.people.map((p) => (
              <button key={p.id} className="chip" aria-pressed={p.id === me.id} onClick={() => choose(p.id)}>
                <Avatar name={p.name} color={ink.get(p.id)} />{p.name}
              </button>
            ))}
            <button className="chip add" onClick={() => setAdding(true)}><UserPlus />Añadir</button>
          </div>
          {user && !linked && me.userId === null && (
            <p className="notice">¿Eres {me.name}? <button className="text-button" onClick={() => run(api.link(id, me.id))}>Guardar en mis cuentas</button></p>
          )}
        </section>
        <section className="paper" aria-label="Platos">
          <p className="hint">Toca lo que {bill.people.length > 1 ? `ha pedido ${me.name}` : 'has pedido'}</p>
          <ul className="lines">
            {bill.items.map((item) => (
              <ItemRow key={item.id} item={item} people={bill.people} me={me} ink={ink}
                onClaim={(w) => run(api.setClaim(id, item.id, me.id, w))}
                onShared={(s) => run(api.setShared(id, item.id, s))} />
            ))}
          </ul>
          <div className="sum"><span>Total</span><strong>{formatCents(split.total)}</strong></div>
        </section>
      </div>

      <div className="side">
        <div className="mine">
          <span><Avatar name={me.name} color={ink.get(me.id)} />{mineLabel}</span>
          <strong aria-live="polite">{formatCents(mineCents)}</strong>
        </div>
        <div className="pane-split">
          <Settlement bill={bill} split={split} toCollect={toCollect} ink={ink}
            onPayer={(personId) => run(api.setPayer(id, personId))}
            onPaid={(personId, paid) => run(api.setPaid(id, personId, paid))}
            onShare={debtors.length ? () => share(summary) : null} />
        </div>
      </div>

      {adding && <AddPeople bill={bill} friends={friends} onClose={() => setAdding(false)} onShare={shareLink}
        onUser={(u) => addUser(u, false)} onName={(name) => enter(api.addPerson(id, name), false)} />}
    </div>
  );
}
