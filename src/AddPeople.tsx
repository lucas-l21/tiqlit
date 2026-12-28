import { Link2, Plus } from 'lucide-react';
import { useState } from 'react';
import type { Friends, User } from '../shared/account.ts';
import type { Bill } from '../shared/types.ts';
import { Avatar, Modal, toast } from './ui.tsx';

export function AddPeople(props: {
  bill: Bill; friends: Friends | null; onClose: () => void; onShare: () => void;
  onUser: (user: User) => Promise<boolean>; onName: (name: string) => Promise<boolean>;
}) {
  const available = props.friends?.friends.filter((f) => !props.bill.people.some((p) => p.userId === f.id)) ?? [];
  const groups = (props.friends?.groups ?? [])
    .map((g) => ({ ...g, missing: available.filter((f) => g.memberIds.includes(f.id)) }))
    .filter((g) => g.missing.length);
  const addGroup = async (missing: User[]) => {
    for (const friend of missing) if (!(await props.onUser(friend))) return;
    props.onClose();
  };
  return (
    <Modal title="Añadir personas" onClose={props.onClose}>
      <div className="stack">
        <button className="button primary" onClick={props.onShare}><Link2 />Pasar el enlace</button>
        <p className="fine">Quien lo abra podrá marcar lo suyo, sin crear cuenta.</p>
        {available.length > 0 && (
          <fieldset>
            <legend>Tus amigos</legend>
            <div className="chips">
              {groups.map((g) => <button key={g.id} className="chip" onClick={() => addGroup(g.missing)}><Plus />{g.name}</button>)}
              {available.map((f) => <button key={f.id} className="chip" onClick={() => props.onUser(f)}><Avatar name={f.name} />{f.name}</button>)}
            </div>
          </fieldset>
        )}
        <NameForm label="Alguien sin móvil" button="Añadir" onAdd={async (name) => {
          const added = await props.onName(name);
          if (added) toast(`${name.trim()} está en la cuenta`);
          return added;
        }} />
      </div>
    </Modal>
  );
}

export function NameForm({ label, button, onAdd }: { label: string; button: string; onAdd: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('');
  return (
    <form className="inline-form" onSubmit={async (e) => { e.preventDefault(); if (await onAdd(name)) setName(''); }}>
      <label>{label}<input required value={name} maxLength={30} placeholder="Nombre" autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
      <button className="button">{button}</button>
    </form>
  );
}
