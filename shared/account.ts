export type User = { id: number; username: string; name: string };
export type Me = User & { friendCode: string };
export type Friends = { friends: User[]; incoming: User[]; outgoing: User[] };
export type BillSummary = { id: string; title: string; createdAt: number; cents: number; people: string[] };

export const USERNAME = /^[a-z0-9_]{3,20}$/;
export const MIN_PASSWORD = 8;
