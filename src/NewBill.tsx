import { useEffect, useRef, useState } from 'react';
import { formatCents } from '../shared/money.ts';
import type { BillSummary } from '../shared/account.ts';
import { account, api, identity } from './api.ts';
import { Install } from './Install.tsx';
import { blankLine, LineEditor, readLines, sumLines, toLine, type Line } from './LineEditor.tsx';
import { readReceipt, sampleReceipt } from './ocr.ts';
import { useFriends, useSession } from './session.tsx';

type Draft = { lines: Line[]; ticketTotal: number | null; photo: string | null; notice: string | null };

export function NewBill() {
  const [progress, setProgress] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  async function read(getPhoto: () => Promise<Blob>) {
    setProgress(0);
    let photo: string | null = null;
    try {
      const blob = await getPhoto();
      photo = URL.createObjectURL(blob);
      const { items, total } = await readReceipt(blob, setProgress);
      setDraft({
        lines: items.length ? items.map(toLine) : [blankLine()],
        ticketTotal: total,
        photo,
        notice: items.length ? null : 'No he encontrado platos en la foto. Prueba con otra más cerca y con luz, o escríbelos aquí.',
      });
    } catch (e) {
      console.error(e);
      setDraft({
        lines: [blankLine()], ticketTotal: null, photo,
        notice: 'No he podido leer esa imagen. Prueba con otra foto o escribe los platos aquí.',
      });
    } finally {
      setProgress(null);
    }
  }

  if (draft) {
    return <Review draft={draft} onBack={() => { if (draft.photo) URL.revokeObjectURL(draft.photo); setDraft(null); }} />;
  }

  if (progress !== null) {
    return (
      <section className="reading" aria-live="polite">
        <div className="paper reading-paper" aria-hidden="true">
          {[72, 54, 86, 61, 78].map((w, i) => (
            <span key={i} style={{ width: `${w}%`, '--on': progress > i / 5 ? 1 : 0 } as React.CSSProperties} />
          ))}
        </div>
        <h1>Leyendo el ticket…</h1>
        <p>{progress > 0 ? `${Math.round(progress * 100)} %` : 'La primera vez tarda un poco más.'}</p>
      </section>
    );
  }

  return (
    <section className="start">
      <h1>Cada uno paga lo que ha pedido</h1>
      <p className="lead">Haz una foto a la cuenta, pasa el enlace y que cada uno marque lo suyo.</p>
      <PhotoButton label="Hacer foto del ticket" capture className="button primary" onPick={(f) => read(async () => f)} />
      <PhotoButton label="Elegir una imagen" className="button" onPick={(f) => read(async () => f)} />
      <div className="start-more">
        <button className="link" onClick={() => read(sampleReceipt)}>Probar con un ticket de ejemplo</button>
        <button className="link" onClick={() => setDraft({ lines: [blankLine()], ticketTotal: null, photo: null, notice: null })}>
          Escribirlo a mano
        </button>
      </div>
      <p className="fine">La foto se lee en tu dispositivo y no se sube a ningún sitio.</p>
      <Install />
      <MyBills />
    </section>
  );
}

const day = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });

function MyBills() {
  const { me } = useSession();
  const [bills, setBills] = useState<BillSummary[]>([]);
  useEffect(() => { if (me) account.bills().then(setBills, () => {}); }, [me?.id]);
  if (!me || !bills.length) return null;
  return (
    <section className="my-bills" aria-labelledby="my-bills">
      <h2 id="my-bills">Tus cuentas</h2>
      <ul className="rows">
        {bills.map((b) => (
          <li key={b.id}><a href={`/t/${b.id}`}>
            <span>{b.title}<small>{day.format(b.createdAt)} · {b.people.join(', ')}</small></span>
            <strong>{formatCents(b.cents)}</strong>
          </a></li>
        ))}
      </ul>
    </section>
  );
}

function PhotoButton(props: { label: string; capture?: boolean; className: string; onPick: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={props.className} onClick={() => input.current!.click()}>{props.label}</button>
      <input
        ref={input} type="file" accept="image/*" hidden aria-label={props.label}
        {...(props.capture ? { capture: 'environment' as const } : {})}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) props.onPick(file);
        }}
      />
    </>
  );
}

function Review({ draft, onBack }: { draft: Draft; onBack: () => void }) {
  const [lines, setLines] = useState(draft.lines);
  const [title, setTitle] = useState('');
  const { me } = useSession();
  const [friends] = useFriends();
  const [typedName, setName] = useState<string | null>(null);
  const name = typedName ?? me?.name ?? '';
  const [friendIds, setFriendIds] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); window.scrollTo(0, 0); }, []);

  const sum = sumLines(lines);
  const diff = draft.ticketTotal === null ? null : draft.ticketTotal - sum;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const read = readLines(lines);
    if ('error' in read) return setError(read.error);
    setSaving(true);
    setError(null);
    try {
      const { id, personId } = await api.create({ title: title.trim() || 'La cuenta', personName: name, items: read.items, friendIds });
      identity.set(id, personId);
      location.assign(`/t/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <form className="review" onSubmit={submit}>
      <button type="button" className="link back" onClick={onBack}>Empezar de nuevo</button>
      <h1 ref={heading} tabIndex={-1}>Repasa los platos</h1>
      <p className="lead">{draft.notice ?? 'Corrige lo que no se haya leído bien antes de compartirla.'}</p>

      {draft.photo && (
        <details className="photo">
          <summary>Ver la foto</summary>
          <img src={draft.photo} alt="Foto del ticket" />
        </details>
      )}

      <LineEditor lines={lines} onChange={setLines}>
        {diff !== null && (
          <p className={diff === 0 ? 'check ok' : 'check warn'}>
            {diff === 0
              ? 'Cuadra con el total del ticket.'
              : `El ticket dice ${formatCents(draft.ticketTotal!)}: ${diff > 0 ? 'faltan' : 'sobran'} ${formatCents(Math.abs(diff))}.`}
          </p>
        )}
      </LineEditor>

      <div className="fields">
        <label>Tu nombre<input required value={name} maxLength={30} autoComplete="given-name" onChange={(e) => setName(e.target.value)} /></label>
        <label>Sitio (opcional)<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
      </div>
      {!!friends?.friends.length && (
        <fieldset className="pick">
          <legend>¿Quién más estaba?</legend>
          <div className="people">
            {friends.groups.filter((g) => g.memberIds.length).map((g) => {
              const on = g.memberIds.every((id) => friendIds.includes(id));
              return <button type="button" key={g.id} className="person group" aria-pressed={on}
                onClick={() => setFriendIds((ids) => [...ids.filter((i) => !g.memberIds.includes(i)), ...(on ? [] : g.memberIds)])}>{g.name}</button>;
            })}
            {friends.friends.map((f) => {
              const on = friendIds.includes(f.id);
              return <button type="button" key={f.id} className="person" aria-pressed={on}
                onClick={() => setFriendIds((ids) => (on ? ids.filter((i) => i !== f.id) : [...ids, f.id]))}>{f.name}</button>;
            })}
          </div>
          <p className="fine">A los demás les puedes pasar el enlace: no necesitan cuenta.</p>
        </fieldset>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" disabled={saving}>{saving ? 'Creando…' : 'Crear la cuenta'}</button>
    </form>
  );
}
