import { useEffect, useState } from 'react';
import { account } from './api.ts';
import { signInHref, useSession } from './session.tsx';

export function InvitePage({ code }: { code: string }) {
  const { me, ready } = useSession();
  const [owner, setOwner] = useState<{ name: string; username: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => { account.invite(code).then(setOwner, (e: Error) => setError(e.message)); }, [code]);

  if (!owner || !ready) return error ? <section className="start"><h1>Enlace no válido</h1><p className="lead">{error}</p></section> : <p className="lead">Un momento…</p>;
  if (done) return <section className="start"><h1>Ya sois amigos</h1><p className="lead">Podéis añadiros a las cuentas con un toque.</p><a className="button primary" href="/">Dividir una cuenta</a></section>;
  return (
    <section className="start">
      <h1>{owner.name} quiere añadirte</h1>
      <p className="lead">@{owner.username} podrá meterte en sus cuentas, y tú en las tuyas.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {me
        ? <button className="button primary" onClick={() => account.acceptInvite(code).then(() => setDone(true), (e: Error) => setError(e.message))}>Añadir a {owner.name}</button>
        : <a className="button primary" href={signInHref()}>Entrar o crear cuenta</a>}
    </section>
  );
}
