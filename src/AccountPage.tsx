import { Copy, LogOut } from 'lucide-react';
import { useState } from 'react';
import { MIN_PASSWORD } from '../shared/account.ts';
import type { Me } from '../shared/account.ts';
import { account } from './api.ts';
import { Install } from './Install.tsx';
import { navigate } from './router.tsx';
import { returnPath, useSession } from './session.tsx';
import { Avatar, confirmAction, Modal, toast } from './ui.tsx';

export function AccountPage() {
  const { me, ready, setMe } = useSession();
  const [recovery, setRecovery] = useState<string | null>(null);
  if (!ready) return null;
  const leave = () => { setRecovery(null); navigate(returnPath() ?? '/', true); };
  if (recovery) return <RecoveryCode code={recovery} onDone={leave} />;
  if (me) return <Profile me={me} />;
  return <Enter onEnter={(user, code) => {
    setMe(user);
    if (code) setRecovery(code);
    else leave();
  }} />;
}

type Mode = 'login' | 'register' | 'recover';
const COPY: Record<Mode, { title: string; lead: string; button: string }> = {
  login: { title: 'Entra en tu cuenta', lead: 'Para tener a mano tus cuentas y a tus amigos.', button: 'Entrar' },
  register: { title: 'Crea tu cuenta', lead: 'Sin correo ni teléfono. Solo un usuario y una contraseña.', button: 'Crear cuenta' },
  recover: { title: 'Recupera tu cuenta', lead: 'Usa el código que guardaste al registrarte y elige otra contraseña.', button: 'Cambiar contraseña' },
};

function Enter({ onEnter }: { onEnter: (me: Me, recoveryCode?: string) => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const copy = COPY[mode];
  const go = (next: Mode) => { setMode(next); setError(null); };

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '');
    const data = { username: field('username'), password: field('password') };
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') return onEnter((await account.login(data)).me);
      const res = mode === 'register'
        ? await account.register({ ...data, name: field('name') })
        : await account.recover({ ...data, code: field('code') });
      onEnter(res.me, res.recoveryCode);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <h1>{copy.title}</h1>
      <p className="soft">{copy.lead}</p>
      <form className="card stack" onSubmit={submit}>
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
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary" disabled={busy}>{copy.button}</button>
        {mode === 'login' && <button type="button" className="button quiet" onClick={() => go('recover')}>He olvidado la contraseña</button>}
      </form>
      {mode === 'login'
        ? <button className="button" onClick={() => go('register')}>Crear una cuenta</button>
        : <button className="button quiet" onClick={() => go('login')}>Ya tengo cuenta</button>}
      <p className="fine">No hace falta cuenta para dividir un ticket ni para entrar con un enlace.</p>
    </div>
  );
}

function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  return (
    <div className="auth">
      <h1>Guarda este código</h1>
      <p className="soft">Es la única forma de recuperar tu cuenta si olvidas la contraseña. No lo volveremos a mostrar.</p>
      <div className="card stack">
        <code className="recovery">{code}</code>
        <button className="button" onClick={async () => {
          try { await navigator.clipboard.writeText(code); toast('Código copiado'); } catch { toast('Cópialo a mano, por favor', true); }
        }}><Copy />Copiar código</button>
        <button className="button primary" onClick={onDone}>Ya lo he guardado</button>
      </div>
    </div>
  );
}

function Profile({ me }: { me: Me }) {
  const { setMe } = useSession();
  const [deleting, setDeleting] = useState(false);
  const run = async (action: () => Promise<unknown>) => { try { await action(); } catch (e) { toast((e as Error).message, true); } };
  return (
    <>
      <h1>Perfil</h1>
      <div className="card row profile"><Avatar name={me.name} /><span className="grow"><b>{me.name}</b><small>@{me.username}</small></span></div>
      <Install />
      <section aria-labelledby="settings">
        <h2 id="settings">Ajustes</h2>
        <ul className="card list">
          <li className="row"><span className="grow"><b>Enlace de amistad</b><small>Renuévalo si ha llegado a quien no debía.</small></span>
            <button className="button quiet small" aria-label="Renovar el enlace de amistad" onClick={async () => {
              if (await confirmAction('¿Renovar tu enlace?', 'El enlace anterior dejará de funcionar. Tus amigos no cambian.', 'Renovar')) {
                await run(async () => { setMe(await account.renewCode()); toast('Enlace renovado'); });
              }
            }}>Renovar</button></li>
          <li className="row"><span className="grow"><b>Borrar mi usuario</b><small>También tus amigos y grupos.</small></span>
            <button className="button quiet small danger-text" aria-label="Borrar mi usuario" onClick={() => setDeleting(true)}>Borrar</button></li>
        </ul>
      </section>
      <button className="button" onClick={() => run(async () => { await account.logout(); setMe(null); })}><LogOut />Cerrar sesión</button>
      {deleting && <DeleteUser onClose={() => setDeleting(false)} onDone={() => { setMe(null); navigate('/', true); }} />}
    </>
  );
}

function DeleteUser({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title="¿Borrar tu usuario?" onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        account.remove(String(new FormData(e.currentTarget).get('password'))).then(onDone, (err: Error) => setError(err.message));
      }}>
        <p>No se puede deshacer. Tu nombre seguirá en las cuentas compartidas hasta que caduquen.</p>
        <label>Tu contraseña<input name="password" type="password" required autoComplete="current-password" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button danger">Borrar mi usuario</button>
      </form>
    </Modal>
  );
}
