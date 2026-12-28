import { useState } from 'react';
import { MIN_PASSWORD } from '../shared/account.ts';
import type { Me, User } from '../shared/account.ts';
import { account } from './api.ts';
import { Groups } from './Groups.tsx';
import { returnPath, useFriends, useSession } from './session.tsx';
import { shareText } from './share.ts';

export function AccountPage() {
  const { me, ready, setMe } = useSession();
  const [recovery, setRecovery] = useState<string | null>(null);

  if (!ready) return <p className="lead" aria-live="polite">Un momento…</p>;
  const leave = () => { const to = returnPath(); if (to) location.assign(to); else setRecovery(null); };
  if (recovery) return <RecoveryCode code={recovery} onDone={leave} />;
  if (!me) {
    return <Enter onEnter={(user, code) => {
      setMe(user);
      if (code) setRecovery(code);
      else leave();
    }} />;
  }
  return <Profile me={me} />;
}

function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await action(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return { run, busy, alert: error && <p className="error" role="alert">{error}</p> };
}

type Mode = 'login' | 'register' | 'recover';
const COPY: Record<Mode, { title: string; lead: string; button: string }> = {
  login: { title: 'Entra en tu cuenta', lead: 'Para tener a mano tus cuentas y a tus amigos.', button: 'Entrar' },
  register: { title: 'Crea tu cuenta', lead: 'Sin correo ni teléfono. Solo un usuario y una contraseña.', button: 'Crear cuenta' },
  recover: { title: 'Recupera tu cuenta', lead: 'Usa el código que guardaste al registrarte y elige otra contraseña.', button: 'Cambiar contraseña' },
};

function Enter({ onEnter }: { onEnter: (me: Me, recoveryCode?: string) => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const { run, busy, alert } = useAction();
  const copy = COPY[mode];

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const field = (name: string) => String(new FormData(e.currentTarget).get(name) ?? '');
    const data = { username: field('username'), password: field('password') };
    const extra = { name: field('name'), code: field('code') };
    void run(async () => {
      if (mode === 'login') return onEnter((await account.login(data)).me);
      const res = mode === 'register'
        ? await account.register({ ...data, name: extra.name })
        : await account.recover({ ...data, code: extra.code });
      onEnter(res.me, res.recoveryCode);
    });
  };

  return (
    <form className="enter" onSubmit={submit}>
      <h1>{copy.title}</h1>
      <p className="lead">{copy.lead}</p>
      {mode === 'register' && <label>Tu nombre<input name="name" required maxLength={30} autoComplete="given-name" /></label>}
      <label>Usuario
        <input name="username" required maxLength={21} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        {mode === 'register' && <small>De 3 a 20 letras sin tilde, números o guiones bajos.</small>}
      </label>
      {mode === 'recover' && <label>Código de recuperación<input name="code" required maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false} /></label>}
      <label>{mode === 'recover' ? 'Contraseña nueva' : 'Contraseña'}
        <input name="password" type="password" required minLength={mode === 'login' ? undefined : MIN_PASSWORD} maxLength={200}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        {mode !== 'login' && <small>Al menos {MIN_PASSWORD} caracteres.</small>}
      </label>
      {alert}
      <button className="button primary" disabled={busy}>{copy.button}</button>
      <div className="start-more">
        {mode !== 'register' && <button type="button" className="link" onClick={() => setMode('register')}>Crear una cuenta</button>}
        {mode !== 'login' && <button type="button" className="link" onClick={() => setMode('login')}>Ya tengo cuenta</button>}
        {mode === 'login' && <button type="button" className="link" onClick={() => setMode('recover')}>He olvidado la contraseña</button>}
      </div>
      <p className="fine">No hace falta cuenta para dividir un ticket ni para entrar con un enlace.</p>
    </form>
  );
}

function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="enter">
      <h1>Guarda este código</h1>
      <p className="lead">Es la única forma de recuperar tu cuenta si olvidas la contraseña. No lo volveremos a mostrar.</p>
      <div className="paper recovery"><code>{code}</code></div>
      <button className="button" onClick={async () => { try { await navigator.clipboard.writeText(code); setCopied(true); } catch { /* se puede copiar a mano */ } }}>
        {copied ? 'Copiado' : 'Copiar código'}
      </button>
      <button className="button primary" onClick={onDone}>Ya lo he guardado</button>
    </section>
  );
}

function Profile({ me }: { me: Me }) {
  const { setMe } = useSession();
  const [friends, setFriends] = useFriends();
  const [username, setUsername] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const asking = useAction();
  const other = useAction();

  const row = (user: User, actions: React.ReactNode) => (
    <li key={user.id}><span>{user.name} <small>@{user.username}</small></span><span className="row-actions">{actions}</span></li>
  );
  const remove = (user: User, label: string) => (
    <button className="link" aria-label={`${label} a ${user.name}`} onClick={() => {
      if (label !== 'Quitar' || confirm(`¿Quitar a ${user.name} de tus amigos?`)) void other.run(async () => setFriends(await account.removeFriend(user.id)));
    }}>{label}</button>
  );

  return (
    <div className="profile">
      <div><h1>{me.name}</h1><p className="lead">@{me.username}</p></div>

      {!!friends?.incoming.length && (
        <section aria-labelledby="incoming">
          <h2 id="incoming">Quieren ser tus amigos</h2>
          <ul className="rows">{friends.incoming.map((u) => row(u, <>
            {remove(u, 'Rechazar')}
            <button className="button small" onClick={() => other.run(async () => setFriends(await account.acceptFriend(u.id)))}>Aceptar</button>
          </>))}</ul>
        </section>
      )}

      <section aria-labelledby="add">
        <h2 id="add">Añadir a un amigo</h2>
        <button className="button primary" onClick={async () => {
          if (await shareText('Añádeme en tiqlit para dividir cuentas:', `${location.origin}/amigo/${me.friendCode}`)) setNote('Enlace copiado.');
        }}>Pasar mi enlace de amistad</button>
        <form className="add-form" onSubmit={(e) => {
          e.preventDefault();
          void asking.run(async () => {
            const next = await account.askFriend(username);
            const name = username.trim().replace(/^@/, '').toLowerCase();
            setFriends(next);
            setNote(next.friends.some((f) => f.username === name) ? 'Ya sois amigos.' : 'Solicitud enviada.');
            setUsername('');
          });
        }}>
          <label>O por su usuario<input required value={username} maxLength={21} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" onChange={(e) => setUsername(e.target.value)} /></label>
          <button className="button" disabled={asking.busy}>Enviar</button>
        </form>
        {asking.alert}
        {note && <p role="status" className="fine">{note}</p>}
      </section>

      <section aria-labelledby="friends">
        <h2 id="friends">Tus amigos</h2>
        {friends && !friends.friends.length && !friends.outgoing.length && <p className="lead">Cuando añadas a alguien, podrás meterlo en una cuenta con un toque.</p>}
        <ul className="rows">
          {friends?.friends.map((u) => row(u, remove(u, 'Quitar')))}
          {friends?.outgoing.map((u) => row(u, <><small>Pendiente</small>{remove(u, 'Cancelar')}</>))}
        </ul>
        {other.alert}
      </section>

      {!!friends?.friends.length && <Groups friends={friends} onChange={setFriends} />}

      <section className="settings">
        <button className="button" onClick={() => other.run(async () => { await account.logout(); setMe(null); })}>Salir</button>
        <details>
          <summary>Más opciones</summary>
          <button className="link" onClick={() => other.run(async () => { setMe(await account.renewCode()); setNote('Enlace renovado. El anterior ya no vale.'); })}>Renovar mi enlace de amistad</button>
          <form className="add-form" onSubmit={(e) => {
            e.preventDefault();
            const password = String(new FormData(e.currentTarget).get('password'));
            if (confirm('¿Borrar tu usuario y tu lista de amigos? No se puede deshacer.')) void other.run(async () => { await account.remove(password); setMe(null); });
          }}>
            <label>Borrar mi usuario: escribe tu contraseña<input name="password" type="password" required autoComplete="current-password" /></label>
            <button className="button">Borrar</button>
          </form>
          <p className="fine">Tu nombre seguirá en las cuentas compartidas hasta que caduquen.</p>
        </details>
      </section>
    </div>
  );
}
