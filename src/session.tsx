import { createContext, useContext, useEffect, useState } from 'react';
import type { Friends, Me } from '../shared/account.ts';
import { account } from './api.ts';

type Session = { me: Me | null; ready: boolean; setMe: (me: Me | null) => void };
const Context = createContext<Session>({ me: null, ready: false, setMe: () => {} });

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ me: Me | null; ready: boolean }>({ me: null, ready: false });
  useEffect(() => {
    // Si falla, se sigue como invitado: el enlace funciona igual.
    account.me().catch(() => null).then((me) => setState({ me, ready: true }));
  }, []);
  return <Context value={{ ...state, setMe: (me) => setState({ me, ready: true }) }}>{children}</Context>;
}

export const useSession = () => useContext(Context);

export function useFriends() {
  const { me } = useSession();
  const [friends, setFriends] = useState<Friends | null>(null);
  useEffect(() => {
    if (me) account.friends().then(setFriends, () => {});
    else setFriends(null);
  }, [me?.id]);
  return [friends, setFriends] as const;
}

/** Solo rutas propias: evita que un enlace manipulado saque de la web al entrar. */
export function returnPath() {
  const path = new URLSearchParams(location.search).get('volver') ?? '';
  return /^\/(amigos|(t|amigo)\/[\w-]+)$/.test(path) ? path : null;
}
export const signInHref = () => `/cuenta?volver=${encodeURIComponent(location.pathname)}`;
