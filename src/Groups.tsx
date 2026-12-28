import { useState } from 'react';
import type { Friends, Group } from '../shared/account.ts';
import { account } from './api.ts';

const namesOf = (group: Group, friends: Friends) =>
  friends.friends.filter((f) => group.memberIds.includes(f.id)).map((f) => f.name).join(', ');

export function Groups({ friends, onChange }: { friends: Friends; onChange: (friends: Friends) => void }) {
  const [editing, setEditing] = useState<Group | 'new' | null>(null);
  return (
    <section aria-labelledby="groups">
      <h2 id="groups">Grupos</h2>
      {!friends.groups.length && !editing && <p className="lead">Junta a los de siempre y añádelos de una vez.</p>}
      <ul className="rows">
        {friends.groups.map((g) => (
          <li key={g.id}>
            <span>{g.name}<small className="under">{namesOf(g, friends) || 'Sin nadie'}</small></span>
            <button className="link" aria-label={`Editar ${g.name}`} onClick={() => setEditing(g)}>Editar</button>
          </li>
        ))}
      </ul>
      {editing
        ? <GroupForm key={editing === 'new' ? 'new' : editing.id} group={editing === 'new' ? null : editing} friends={friends}
            onDone={(next) => { if (next) onChange(next); setEditing(null); }} />
        : <button className="button" onClick={() => setEditing('new')}>Crear un grupo</button>}
    </section>
  );
}

function GroupForm({ group, friends, onDone }: { group: Group | null; friends: Friends; onDone: (next?: Friends) => void }) {
  const [name, setName] = useState(group?.name ?? '');
  const [ids, setIds] = useState<number[]>(group?.memberIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const run = (action: Promise<Friends>) => action.then(onDone, (e: Error) => setError(e.message));
  return (
    <form className="enter group-form" onSubmit={(e) => { e.preventDefault(); void run(account.saveGroup({ name, memberIds: ids }, group?.id)); }}>
      <label>Nombre del grupo<input required value={name} maxLength={30} autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
      <fieldset className="pick">
        <legend>Quién está</legend>
        <div className="people">
          {friends.friends.map((f) => {
            const on = ids.includes(f.id);
            return <button type="button" key={f.id} className="person" aria-pressed={on} onClick={() => setIds((all) => (on ? all.filter((i) => i !== f.id) : [...all, f.id]))}>{f.name}</button>;
          })}
        </div>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary">Guardar grupo</button>
      <div className="start-more">
        <button type="button" className="link" onClick={() => onDone()}>Cancelar</button>
        {group && <button type="button" className="link" onClick={() => { if (confirm(`¿Borrar el grupo «${group.name}»? Seguiréis siendo amigos.`)) void run(account.removeGroup(group.id)); }}>Borrar grupo</button>}
      </div>
    </form>
  );
}
