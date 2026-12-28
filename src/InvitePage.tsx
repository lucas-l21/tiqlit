import { useEffect, useState } from 'react';
import { account } from './api.ts';
import { signInHref, useSession } from './session.tsx';
import { Avatar, Empty, TopBar } from './ui.tsx';

export function InvitePage({ code }: { code: string }) {
  const { me, ready } = useSession();
  const [owner, setOwner] = useState<{ name: string; username: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => { account.invite(code).then(setOwner, (e: Error) => setError(e.message)); }, [code]);

  return (
    <>
      <TopBar title="Invitación" back="/" />
      {!owner || !ready ? error && <Empty icon={null} title="Enlace no válido"><p className="soft">{error}</p></Empty>
        : done ? <Empty icon={<Avatar name={owner.name} />} title={`${owner.name} ya está entre tus amigos`}>
            <p className="soft">Podéis añadiros a las cuentas con un toque.</p><a className="button primary" href="/">Ir a mis cuentas</a>
          </Empty>
        : <Empty icon={<Avatar name={owner.name} />} title={`${owner.name} quiere añadirte`}>
            <p className="soft">@{owner.username} podrá meterte en sus cuentas, y tú en las tuyas.</p>
            {error && <p className="error" role="alert">{error}</p>}
            {me
              ? <button className="button primary" onClick={() => account.acceptInvite(code).then(() => setDone(true), (e: Error) => setError(e.message))}>Añadir a {owner.name}</button>
              : <a className="button primary" href={signInHref()}>Entrar o crear cuenta</a>}
          </Empty>}
    </>
  );
}
