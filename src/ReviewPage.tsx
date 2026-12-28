import { useEffect, useState } from 'react';
import { formatCents } from '../shared/money.ts';
import { api, identity } from './api.ts';
import { getDraft, setDraft } from './draft.ts';
import { LineEditor, readLines, sumLines } from './LineEditor.tsx';
import { navigate } from './router.tsx';
import { useFriends, useSession } from './session.tsx';
import { Avatar, TopBar } from './ui.tsx';

export function ReviewPage() {
  const [draft] = useState(getDraft);
  const [lines, setLines] = useState(draft?.lines ?? []);
  const [title, setTitle] = useState('');
  const { me } = useSession();
  const [friends] = useFriends();
  const [typedName, setName] = useState<string | null>(null);
  const name = typedName ?? me?.name ?? '';
  const [friendIds, setFriendIds] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Al recargar se pierde el borrador: se vuelve al inicio.
  useEffect(() => { if (!draft) navigate('/', true); }, [draft]);
  if (!draft) return null;

  const diff = draft.ticketTotal === null ? null : draft.ticketTotal - sumLines(lines);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const read = readLines(lines);
    if ('error' in read) return setError(read.error);
    setSaving(true);
    setError(null);
    try {
      const { id, personId } = await api.create({ title: title.trim() || 'La cuenta', personName: name, items: read.items, friendIds });
      identity.set(id, personId);
      setDraft(null);
      navigate(`/t/${id}`, true);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <form className="task" onSubmit={submit}>
      <TopBar title={draft.photo ? 'Repasa los platos' : 'Cuenta nueva'} back="/" />
      <p className={draft.notice ? 'notice' : 'soft'}>{draft.notice ?? (draft.photo ? 'Corrige lo que no se haya leído bien antes de compartirla.' : 'Escribe cada plato con su importe total.')}</p>
      {draft.photo && (
        <details className="card fold">
          <summary>Comparar con la foto</summary>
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

      <div className="card fields">
        <label>Tu nombre<input required value={name} maxLength={30} autoComplete="given-name" onChange={(e) => setName(e.target.value)} /></label>
        <label>Sitio (opcional)<input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></label>
        {!!friends?.friends.length && (
          <fieldset>
            <legend>¿Quién más estaba?</legend>
            <div className="chips">
              {friends.groups.filter((g) => g.memberIds.length).map((g) => {
                const on = g.memberIds.every((id) => friendIds.includes(id));
                return <button type="button" key={g.id} className="chip" aria-pressed={on}
                  onClick={() => setFriendIds((ids) => [...ids.filter((i) => !g.memberIds.includes(i)), ...(on ? [] : g.memberIds)])}>{g.name}</button>;
              })}
              {friends.friends.map((f) => {
                const on = friendIds.includes(f.id);
                return <button type="button" key={f.id} className="chip" aria-pressed={on}
                  onClick={() => setFriendIds((ids) => (on ? ids.filter((i) => i !== f.id) : [...ids, f.id]))}><Avatar name={f.name} />{f.name}</button>;
              })}
            </div>
            <p className="fine">A los demás les puedes pasar el enlace: no necesitan cuenta.</p>
          </fieldset>
        )}
      </div>
      <div className="dock">
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary" disabled={saving}>{saving ? 'Creando…' : 'Crear la cuenta'}</button>
      </div>
    </form>
  );
}
