export type User = { id: number; username: string; name: string };
export type Me = User & { friendCode: string };
export type Group = { id: number; name: string; memberIds: number[] };
export type Friends = { friends: User[]; incoming: User[]; outgoing: User[]; groups: Group[] };
export type BillSummary = { id: string; title: string; createdAt: number; cents: number; people: string[]; balance: number; pending: number };

export const USERNAME = /^[a-z0-9_]{3,20}$/;
export const MIN_PASSWORD = 8;
