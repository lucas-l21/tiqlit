import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Bill, BillEdit, NewItem } from '../shared/types.ts';

export const LIMITS = { people: 40, items: 150, days: 30 };

export type NewPerson = { name: string; userId: number | null };
type ItemRow = { id: number; name: string; qty: number; cents: number; shared: number };

export class Store {
  readonly db: DatabaseSync;
  private lastId = 0;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        password TEXT NOT NULL,
        recovery TEXT NOT NULL,
        friend_code TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS friendships (
        requester INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        addressee INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        accepted INTEGER NOT NULL,
        PRIMARY KEY (requester, addressee)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS friendships_addressee ON friendships(addressee);
      CREATE TABLE IF NOT EXISTS groups (
        id INTEGER PRIMARY KEY,
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS groups_owner ON groups(owner_id);
      CREATE TABLE IF NOT EXISTS group_members (
        group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (group_id, user_id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS bills (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 1,
        payer_id INTEGER,
        created_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS people (
        id INTEGER PRIMARY KEY,
        bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
        name TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS people_bill ON people(bill_id);
      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY,
        bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        qty INTEGER NOT NULL,
        cents INTEGER NOT NULL,
        shared INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE INDEX IF NOT EXISTS items_bill ON items(bill_id);
      CREATE TABLE IF NOT EXISTS claims (
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        weight INTEGER NOT NULL,
        PRIMARY KEY (item_id, person_id)
      ) STRICT;
    `);
    // Columnas que no existían en versiones anteriores.
    const columns = this.db.prepare('PRAGMA table_info(people)').all() as { name: string }[];
    if (!columns.some((c) => c.name === 'user_id')) {
      this.db.exec('ALTER TABLE people ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
    }
    if (!columns.some((c) => c.name === 'paid')) this.db.exec('ALTER TABLE people ADD COLUMN paid INTEGER');
    this.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS people_user ON people(user_id, bill_id) WHERE user_id IS NOT NULL');
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /**
   * SQLite reutiliza los id al borrar la última fila. Aquí no puede pasar: un móvil que recuerda
   * ser la persona 5 acabaría siendo otra. Siempre crecen y son mayores que los antiguos.
   */
  private nextId() {
    return (this.lastId = Math.max(this.lastId + 1, Date.now() * 1000));
  }

  private touch(billId: string) {
    this.db.prepare('UPDATE bills SET rev = rev + 1 WHERE id = ?').run(billId);
  }

  createBill(title: string, items: NewItem[], people: NewPerson[]) {
    // El enlace es la única llave de la cuenta: 96 bits aleatorios.
    const id = randomBytes(12).toString('base64url');
    return this.tx(() => {
      this.deleteExpired();
      this.db.prepare('INSERT INTO bills (id, title, created_at) VALUES (?, ?, ?)').run(id, title, Date.now());
      this.insertItems(id, items);
      const [personId] = people.map((p) => this.insertPerson(id, p));
      this.db.prepare('UPDATE bills SET payer_id = ? WHERE id = ?').run(personId!, id);
      return { id, personId: personId! };
    });
  }

  deleteExpired(now = Date.now()) {
    this.db.prepare('DELETE FROM bills WHERE created_at < ?').run(now - LIMITS.days * 86_400_000);
  }

  private insertItems(billId: string, items: NewItem[]) {
    const insert = this.db.prepare('INSERT INTO items (id, bill_id, name, qty, cents) VALUES (?, ?, ?, ?, ?)');
    for (const i of items) insert.run(this.nextId(), billId, i.name, i.qty, i.cents);
  }

  editBill(billId: string, edit: BillEdit) {
    this.tx(() => {
      if (edit.title !== undefined) this.db.prepare('UPDATE bills SET title = ? WHERE id = ?').run(edit.title, billId);
      const update = this.db.prepare('UPDATE items SET name = ?, qty = ?, cents = ? WHERE id = ? AND bill_id = ?');
      for (const i of edit.update) update.run(i.name, i.qty, i.cents, i.id, billId);
      const remove = this.db.prepare('DELETE FROM items WHERE id = ? AND bill_id = ?');
      for (const id of edit.remove) remove.run(id, billId);
      this.insertItems(billId, edit.add);
      this.touch(billId);
    });
  }

  removePerson(billId: string, personId: number) {
    this.tx(() => {
      this.db.prepare('DELETE FROM people WHERE id = ? AND bill_id = ?').run(personId, billId);
      this.touch(billId);
    });
  }

  setPaid(billId: string, personId: number, cents: number | null) {
    this.tx(() => {
      this.db.prepare('UPDATE people SET paid = ? WHERE id = ? AND bill_id = ?').run(cents, personId, billId);
      this.touch(billId);
    });
  }

  private insertPerson(billId: string, { name, userId }: NewPerson) {
    const id = this.nextId();
    this.db.prepare('INSERT INTO people (id, bill_id, name, user_id) VALUES (?, ?, ?, ?)').run(id, billId, name, userId);
    return id;
  }

  linkPerson(billId: string, personId: number, userId: number) {
    this.tx(() => {
      this.db.prepare('UPDATE people SET user_id = ? WHERE id = ? AND bill_id = ?').run(userId, personId, billId);
      this.touch(billId);
    });
  }

  addPerson(billId: string, person: NewPerson) {
    return this.tx(() => {
      const id = this.insertPerson(billId, person);
      this.touch(billId);
      return id;
    });
  }

  setPayer(billId: string, personId: number) {
    this.tx(() => {
      this.db.prepare('UPDATE bills SET payer_id = ? WHERE id = ?').run(personId, billId);
      // Lo devuelto era para quien había pagado antes.
      this.db.prepare('UPDATE people SET paid = NULL WHERE bill_id = ?').run(billId);
      this.touch(billId);
    });
  }

  setShared(billId: string, itemId: number, shared: boolean) {
    this.tx(() => {
      this.db.prepare('UPDATE items SET shared = ? WHERE id = ? AND bill_id = ?').run(Number(shared), itemId, billId);
      this.touch(billId);
    });
  }

  setClaim(billId: string, itemId: number, personId: number, weight: number) {
    this.tx(() => {
      if (weight === 0) {
        this.db.prepare('DELETE FROM claims WHERE item_id = ? AND person_id = ?').run(itemId, personId);
      } else {
        this.db
          .prepare('INSERT INTO claims VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET weight = excluded.weight')
          .run(itemId, personId, weight);
      }
      this.touch(billId);
    });
  }

  getBill(id: string): Bill | null {
    const bill = this.db.prepare('SELECT title, rev, payer_id FROM bills WHERE id = ?').get(id) as
      | { title: string; rev: number; payer_id: number | null }
      | undefined;
    if (!bill) return null;
    const people = this.db.prepare('SELECT id, name, user_id AS userId, paid FROM people WHERE bill_id = ? ORDER BY id').all(id) as Bill['people'];
    const items = this.db
      .prepare('SELECT id, name, qty, cents, shared FROM items WHERE bill_id = ? ORDER BY id')
      .all(id) as ItemRow[];
    const claims = this.db
      .prepare(
        `SELECT item_id, person_id, weight FROM claims
         JOIN items ON items.id = item_id WHERE bill_id = ? ORDER BY person_id`,
      )
      .all(id) as { item_id: number; person_id: number; weight: number }[];
    return {
      id,
      rev: bill.rev,
      title: bill.title,
      payerId: bill.payer_id,
      people: people.map((p) => ({ ...p })),
      items: items.map((i) => ({
        ...i,
        shared: i.shared === 1,
        claims: claims.filter((c) => c.item_id === i.id).map((c) => ({ personId: c.person_id, weight: c.weight })),
      })),
    };
  }

  close() {
    this.db.close();
  }
}
