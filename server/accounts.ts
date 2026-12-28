import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { BillSummary, Friends, Group, Me, User } from '../shared/account.ts';

export const SESSION_DAYS = 180;
const SCRYPT = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const token = (bytes: number) => randomBytes(bytes).toString('base64url');

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 32, SCRYPT, (e, key) => (e ? reject(e) : resolve(key))));

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}:${(await derive(password, salt)).toString('base64')}`;
}

async function checkPassword(password: string, stored: string) {
  const [salt, key] = stored.split(':').map((part) => Buffer.from(part, 'base64'));
  return timingSafeEqual(await derive(password, salt!), key!);
}

/** 80 bits en letras y números que no se confunden al copiarlos a mano. */
function newRecoveryCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const chars = [...randomBytes(16)].map((b) => alphabet[b % 32]).join('');
  return chars.match(/.{4}/g)!.join('-');
}
const recoveryHash = (code: string) => sha256(code.toUpperCase().replace(/[^A-Z2-9]/g, ''));

type UserRow = { id: number; username: string; name: string; friend_code: string; password: string; recovery: string };
const publicUser = (r: UserRow): User => ({ id: r.id, username: r.username, name: r.name });

export class Accounts {
  private db: DatabaseSync;
  // Se compara contra esto si el usuario no existe, para no delatarlo por el tiempo de respuesta.
  private decoy = hashPassword(token(12));

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private row(where: 'id' | 'username' | 'friend_code', value: string | number) {
    return this.db.prepare(`SELECT * FROM users WHERE ${where} = ?`).get(value) as UserRow | undefined;
  }

  async register(username: string, name: string, password: string) {
    const recoveryCode = newRecoveryCode();
    const hash = await hashPassword(password);
    const { changes, lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO users (username, name, password, recovery, friend_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (username) DO NOTHING`,
      )
      .run(username, name, hash, recoveryHash(recoveryCode), token(12), Date.now());
    return changes ? { userId: Number(lastInsertRowid), recoveryCode } : null;
  }

  async login(username: string, password: string): Promise<number | null> {
    const user = this.row('username', username);
    const ok = await checkPassword(password, user?.password ?? (await this.decoy));
    return user && ok ? user.id : null;
  }

  /** Cambia la contraseña, renueva el código y cierra las demás sesiones. */
  async recover(username: string, code: string, password: string) {
    const hash = await hashPassword(password);
    const recoveryCode = newRecoveryCode();
    const user = this.db
      .prepare('UPDATE users SET password = ?, recovery = ? WHERE username = ? AND recovery = ? RETURNING id')
      .get(hash, recoveryHash(recoveryCode), username, recoveryHash(code)) as { id: number } | undefined;
    if (!user) return null;
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    return { userId: user.id, recoveryCode };
  }

  async deleteUser(userId: number, password: string) {
    const user = this.row('id', userId);
    if (!user || !(await checkPassword(password, user.password))) return false;
    this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    return true;
  }

  createSession(userId: number) {
    const value = token(32);
    this.db
      .prepare('INSERT INTO sessions VALUES (?, ?, ?)')
      .run(sha256(value), userId, Date.now() + SESSION_DAYS * 86_400_000);
    return value;
  }

  endSession(value: string) {
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(sha256(value));
  }

  deleteExpired(now = Date.now()) {
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  }

  me(session: string | undefined): Me | null {
    if (!session) return null;
    const user = this.db
      .prepare('SELECT users.* FROM sessions JOIN users ON users.id = user_id WHERE token = ? AND expires_at > ?')
      .get(sha256(session), Date.now()) as UserRow | undefined;
    return user ? { ...publicUser(user), friendCode: user.friend_code } : null;
  }

  byUsername(username: string) {
    const user = this.row('username', username);
    return user ? publicUser(user) : null;
  }

  byFriendCode(code: string) {
    const user = this.row('friend_code', code);
    return user ? publicUser(user) : null;
  }

  renewFriendCode(userId: number) {
    this.db.prepare('UPDATE users SET friend_code = ? WHERE id = ?').run(token(12), userId);
  }

  friends(userId: number): Friends {
    const rows = this.db
      .prepare(
        `SELECT users.id, username, name, accepted, requester = ? AS mine FROM friendships
         JOIN users ON users.id = CASE WHEN requester = ? THEN addressee ELSE requester END
         WHERE ? IN (requester, addressee) ORDER BY name COLLATE NOCASE`,
      )
      .all(userId, userId, userId) as (User & { accepted: number; mine: number })[];
    const pick = (test: (r: (typeof rows)[number]) => boolean) =>
      rows.filter(test).map(({ id, username, name }) => ({ id, username, name }));
    return {
      friends: pick((r) => r.accepted === 1),
      incoming: pick((r) => !r.accepted && !r.mine),
      outgoing: pick((r) => !r.accepted && !!r.mine),
      groups: this.groups(userId),
    };
  }

  private groups(ownerId: number): Group[] {
    const groups = this.db
      .prepare('SELECT id, name FROM groups WHERE owner_id = ? ORDER BY name COLLATE NOCASE')
      .all(ownerId) as Omit<Group, 'memberIds'>[];
    const members = this.db.prepare('SELECT user_id AS id FROM group_members WHERE group_id = ?');
    return groups.map((g) => ({ ...g, memberIds: (members.all(g.id) as { id: number }[]).map((m) => m.id) }));
  }

  /** Crea el grupo, o cambia uno propio si se indica cuál. */
  saveGroup(ownerId: number, name: string, memberIds: number[], groupId?: number): boolean {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      let id = groupId;
      if (id === undefined) {
        id = Number(this.db.prepare('INSERT INTO groups (owner_id, name) VALUES (?, ?)').run(ownerId, name).lastInsertRowid);
      } else if (!this.db.prepare('UPDATE groups SET name = ? WHERE id = ? AND owner_id = ?').run(name, id, ownerId).changes) {
        this.db.exec('ROLLBACK');
        return false;
      }
      this.db.prepare('DELETE FROM group_members WHERE group_id = ?').run(id);
      const insert = this.db.prepare('INSERT INTO group_members VALUES (?, ?)');
      for (const member of memberIds) insert.run(id, member);
      this.db.exec('COMMIT');
      return true;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  removeGroup(ownerId: number, groupId: number) {
    this.db.prepare('DELETE FROM groups WHERE id = ? AND owner_id = ?').run(groupId, ownerId);
  }

  areFriends(a: number, b: number) {
    return !!this.db
      .prepare(
        `SELECT 1 FROM friendships WHERE accepted = 1
         AND ((requester = ? AND addressee = ?) OR (requester = ? AND addressee = ?))`,
      )
      .get(a, b, b, a);
  }

  /** Si la otra persona ya lo había pedido, cuenta como aceptar. */
  requestFriend(from: number, to: number) {
    if (this.acceptFriend(from, to) || this.areFriends(from, to)) return;
    this.db.prepare('INSERT INTO friendships VALUES (?, ?, 0) ON CONFLICT DO NOTHING').run(from, to);
  }

  acceptFriend(userId: number, requester: number) {
    return this.db
      .prepare('UPDATE friendships SET accepted = 1 WHERE requester = ? AND addressee = ? AND accepted = 0')
      .run(requester, userId).changes > 0;
  }

  /** Quien comparte su enlace ya ha dicho que sí; quien lo abre lo confirma. */
  befriend(owner: number, opener: number) {
    if (this.areFriends(owner, opener)) return;
    this.removeFriend(owner, opener);
    this.db.prepare('INSERT INTO friendships VALUES (?, ?, 1)').run(owner, opener);
  }

  removeFriend(a: number, b: number) {
    this.db
      .prepare('DELETE FROM friendships WHERE (requester = ? AND addressee = ?) OR (requester = ? AND addressee = ?)')
      .run(a, b, b, a);
    const leave = this.db.prepare(
      'DELETE FROM group_members WHERE user_id = ? AND group_id IN (SELECT id FROM groups WHERE owner_id = ?)',
    );
    leave.run(a, b);
    leave.run(b, a);
  }

  bills(userId: number): BillSummary[] {
    const rows = this.db
      .prepare(
        `SELECT bills.id, title, created_at AS createdAt,
           (SELECT coalesce(sum(cents), 0) FROM items WHERE bill_id = bills.id) AS cents
         FROM bills JOIN people ON people.bill_id = bills.id
         WHERE people.user_id = ? ORDER BY created_at DESC`,
      )
      .all(userId) as Omit<BillSummary, 'people'>[];
    const names = this.db.prepare('SELECT name FROM people WHERE bill_id = ? ORDER BY id');
    return rows.map((r) => ({ ...r, people: (names.all(r.id) as { name: string }[]).map((p) => p.name) }));
  }
}
