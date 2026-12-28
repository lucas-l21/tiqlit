import type { BillSummary, Friends, Me } from '../shared/account.ts';
import type { Bill, BillEdit, NewItem } from '../shared/types.ts';

async function request<T>(method: string, path: string, data?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: data ? { 'content-type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch {
    throw new Error('No hay conexión. Inténtalo otra vez.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? 'Algo ha fallado. Inténtalo otra vez.');
  return body as T;
}

const bills = <T,>(method: string, path: string, data?: unknown) => request<T>(method, `/bills${path}`, data);

export const api = {
  create: (data: { title: string; personName: string; items: NewItem[]; friendIds: number[] }) =>
    bills<{ id: string; personId: number }>('POST', '', data),
  get: (id: string) => bills<Bill>('GET', `/${id}`),
  addPerson: (id: string, name: string) => bills<{ personId: number; bill: Bill }>('POST', `/${id}/people`, { name }),
  addUser: (id: string, userId: number, personId?: number) => bills<{ personId: number; bill: Bill }>('POST', `/${id}/people`, { userId, personId }),
  link: (id: string, personId: number) => bills<Bill>('PUT', `/${id}/people/${personId}/link`),
  edit: (id: string, edit: BillEdit) => bills<Bill>('PATCH', `/${id}`, edit),
  removePerson: (id: string, personId: number) => bills<Bill>('DELETE', `/${id}/people/${personId}`),
  setPaid: (id: string, personId: number, paid: boolean) => bills<Bill>('PUT', `/${id}/people/${personId}/paid`, { paid }),
  setPayer: (id: string, personId: number) => bills<Bill>('PUT', `/${id}/payer`, { personId }),
  setShared: (id: string, itemId: number, shared: boolean) =>
    bills<Bill>('PUT', `/${id}/items/${itemId}/shared`, { shared }),
  setClaim: (id: string, itemId: number, personId: number, weight: number) =>
    bills<Bill>('PUT', `/${id}/items/${itemId}/claims`, { personId, weight }),
};

type Credentials = { username: string; password: string };

export const account = {
  me: () => request<Me | null>('GET', '/me'),
  bills: () => request<BillSummary[]>('GET', '/me/bills'),
  register: (data: Credentials & { name: string }) => request<{ me: Me; recoveryCode: string }>('POST', '/auth/register', data),
  login: (data: Credentials) => request<{ me: Me }>('POST', '/auth/login', data),
  recover: (data: Credentials & { code: string }) => request<{ me: Me; recoveryCode: string }>('POST', '/auth/recover', data),
  logout: () => request('POST', '/auth/logout'),
  remove: (password: string) => request('POST', '/me/delete', { password }),
  renewCode: () => request<Me>('POST', '/me/friend-code'),
  friends: () => request<Friends>('GET', '/friends'),
  askFriend: (username: string) => request<Friends>('POST', '/friends', { username }),
  acceptFriend: (id: number) => request<Friends>('POST', `/friends/${id}/accept`),
  removeFriend: (id: number) => request<Friends>('DELETE', `/friends/${id}`),
  saveGroup: (data: { name: string; memberIds: number[] }, id?: number) =>
    id === undefined ? request<Friends>('POST', '/groups', data) : request<Friends>('PUT', `/groups/${id}`, data),
  removeGroup: (id: number) => request<Friends>('DELETE', `/groups/${id}`),
  invite: (code: string) => request<{ name: string; username: string }>('GET', `/invites/${code}`),
  acceptInvite: (code: string) => request<Friends>('POST', `/invites/${code}`),
};

const key = (billId: string) => `tiqlit:${billId}`;

export const identity = {
  get: (billId: string) => {
    try { return Number(localStorage.getItem(key(billId))) || null; } catch { return null; }
  },
  set: (billId: string, personId: number) => {
    try { localStorage.setItem(key(billId), String(personId)); } catch { /* modo privado: se pregunta de nuevo */ }
  },
};
