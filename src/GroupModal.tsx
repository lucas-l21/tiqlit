import { useState } from 'react';
import type { Friends, Group } from '../shared/account.ts';
import { account } from './api.ts';
import { Avatar, confirmAction, Modal } from './ui.tsx';

export function GroupModal({ group, friends, onClose, onSaved }: {
  group: Group | null; friends: Friends; onClose: () => void; onSaved: (next: Friends) => void;
}) {
  const [name, setName] = useState(group?.name ?? '');
  const [ids, setIds] = useState<number[]>(group?.memberIds ?? []);
  const [error, setError] = useState<string | null>(null);
  const run = (action: Promise<Friends>) => action.then(onSaved, (e: Error) => setError(e.message));
  return (
    <Modal title={group ? 'Editar grupo' : 'Crear grupo'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(account.saveGroup({ name, memberIds: ids }, group?.id)); }}>
        <label>Nombre del grupo<input required value={name} maxLength={30} autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
        <fieldset>
          <legend>Quién está</legend>
          <div className="chips">
            {friends.friends.map((f) => {
              const on = ids.includes(f.id);
              return <button type="button" key={f.id} className="chip" aria-pressed={on} onClick={() => setIds((all) => (on ? all.filter((i) => i !== f.id) : [...all, f.id]))}><Avatar name={f.name} />{f.name}</button>;
            })}
          </div>
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary">Guardar grupo</button>
        {group && <button type="button" className="button quiet danger-text" onClick={async () => {
          if (await confirmAction(`¿Borrar «${group.name}»?`, 'Solo se borra el grupo. Seguiréis siendo amigos.', 'Borrar grupo')) void run(account.removeGroup(group.id));
        }}>Borrar grupo</button>}
      </form>
    </Modal>
  );
}
