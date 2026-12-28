import { Link2, Plus, UsersRound } from 'lucide-react';
import { useState } from 'react';
import type { Group, User } from '../shared/account.ts';
import { account } from './api.ts';
import { GroupModal } from './GroupModal.tsx';
import { signInHref, useFriends, useSession } from './session.tsx';
import { shareText } from './share.ts';
import { Avatar, confirmAction, Empty, toast } from './ui.tsx';

export function FriendsPage() {
  const { me, ready } = useSession();
  const [friends, setFriends] = useFriends();
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [group, setGroup] = useState<Group | 'new' | null>(null);
  if (!ready) return null;
  if (!me) {
    return <><h1>Amigos</h1>
      <Empty icon={<UsersRound />} title="Añade a los de siempre con un toque">
        <p className="soft">Con una cuenta puedes guardar a tus amigos y tenerlos listos en cada ticket.</p>
        <a className="button primary" href={signInHref()}>Entrar o crear cuenta</a>
      </Empty></>;
  }
  if (!friends) return <h1>Amigos</h1>;

  const change = async (action: Promise<typeof friends>) => {
    try { setFriends(await action); } catch (e) { toast((e as Error).message, true); }
  };
  const row = (u: User, actions: React.ReactNode) => (
    <li key={u.id} className="row"><Avatar name={u.name} /><span className="grow"><b>{u.name}</b><small>@{u.username}</small></span>{actions}</li>
  );
  const remove = async (u: User) => {
    if (await confirmAction(`¿Quitar a ${u.name}?`, 'Dejaréis de ser amigos y saldrá de tus grupos. Las cuentas que ya compartís no cambian.', 'Quitar')) {
      await change(account.removeFriend(u.id));
    }
  };

  return (
    <>
      <h1>Amigos</h1>
      {friends.incoming.length > 0 && (
        <section aria-labelledby="incoming">
          <h2 id="incoming">Solicitudes</h2>
          <ul className="card list">{friends.incoming.map((u) => row(u, <>
            <button className="button quiet small" aria-label={`Rechazar a ${u.name}`} onClick={() => change(account.removeFriend(u.id))}>Rechazar</button>
            <button className="button primary small" aria-label={`Aceptar a ${u.name}`} onClick={() => change(account.acceptFriend(u.id))}>Aceptar</button>
          </>))}</ul>
        </section>
      )}

      <section className="card stack" aria-label="Añadir a un amigo">
        <button className="button primary" onClick={async () => {
          if (await shareText('Añádeme en tiqlit para dividir cuentas:', `${location.origin}/amigo/${me.friendCode}`)) toast('Enlace copiado');
        }}><Link2 />Pasar mi enlace de amistad</button>
        <form className="inline-form" onSubmit={async (e) => {
          e.preventDefault();
          try {
            const next = await account.askFriend(username);
            const name = username.trim().replace(/^@/, '').toLowerCase();
            setFriends(next);
            setUsername('');
            setError(null);
            toast(next.friends.some((f) => f.username === name) ? 'Ya sois amigos' : 'Solicitud enviada');
          } catch (err) { setError((err as Error).message); }
        }}>
          <label>O busca por usuario<input required value={username} maxLength={21} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" onChange={(e) => setUsername(e.target.value)} /></label>
          <button className="button">Enviar</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {friends.friends.length + friends.outgoing.length > 0 && (
        <section aria-labelledby="friends">
          <h2 id="friends">Tus amigos</h2>
          <ul className="card list">
            {friends.friends.map((u) => row(u, <button className="button quiet small" aria-label={`Quitar a ${u.name}`} onClick={() => remove(u)}>Quitar</button>))}
            {friends.outgoing.map((u) => row(u, <><small>Pendiente</small><button className="button quiet small" aria-label={`Cancelar la solicitud a ${u.name}`} onClick={() => change(account.removeFriend(u.id))}>Cancelar</button></>))}
          </ul>
        </section>
      )}

      {friends.friends.length > 0 && (
        <section aria-labelledby="groups">
          <div className="section-head"><h2 id="groups">Grupos</h2><button className="button quiet small" onClick={() => setGroup('new')}><Plus />Crear grupo</button></div>
          {friends.groups.length > 0 ? (
            <ul className="card list">{friends.groups.map((g) => (
              <li key={g.id} className="row"><span className="grow"><b>{g.name}</b>
                <small>{friends.friends.filter((f) => g.memberIds.includes(f.id)).map((f) => f.name).join(', ') || 'Sin nadie'}</small></span>
                <button className="button quiet small" aria-label={`Editar ${g.name}`} onClick={() => setGroup(g)}>Editar</button></li>
            ))}</ul>
          ) : <p className="soft">Junta a los de siempre y añádelos de una vez.</p>}
        </section>
      )}
      {group && <GroupModal group={group === 'new' ? null : group} friends={friends} onClose={() => setGroup(null)} onSaved={(next) => { setFriends(next); setGroup(null); }} />}
    </>
  );
}
