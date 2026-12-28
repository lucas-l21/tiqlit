import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { Store } from '../server/store.ts';

const PASS = 'clave-de-prueba';

function setup(store = new Store(':memory:')) {
  const app = createApp(store);
  /** Un navegador con su propia cookie. */
  const browser = () => {
    let cookie = '';
    const call = async (method: string, path: string, data?: unknown) => {
      const res = await app.request(`/api${path}`, {
        method, headers: { 'content-type': 'application/json', cookie },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0]!;
      return { status: res.status, body: (await res.json()) as any, set };
    };
    return { call, copy: () => cookie };
  };
  const join = async (username: string) => {
    const b = browser();
    const res = await b.call('POST', '/auth/register', { username, name: username, password: PASS });
    assert.equal(res.status, 201);
    return { ...b, id: res.body.me.id as number, code: res.body.me.friendCode as string, recovery: res.body.recoveryCode as string, set: res.set! };
  };
  return { app, store, browser, join };
}
const items = [{ name: 'Bravas', qty: 1, cents: 700 }];

test('registro, sesión y salida', async () => {
  const { browser, join, store } = setup();
  const ana = await join('ana');
  assert.match(ana.set, /HttpOnly/i);
  assert.match(ana.set, /SameSite=Lax/i);
  assert.equal((await ana.call('GET', '/me')).body.username, 'ana');
  assert.equal((await browser().call('POST', '/auth/register', { username: 'ANA', name: 'x', password: PASS })).status, 409);
  assert.equal((await browser().call('POST', '/auth/register', { username: 'b', name: 'x', password: PASS })).status, 400);
  assert.equal((await browser().call('POST', '/auth/register', { username: 'bea', name: 'x', password: 'corta' })).status, 400);

  const dump = JSON.stringify([store.db.prepare('SELECT * FROM users').all(), store.db.prepare('SELECT * FROM sessions').all()]);
  for (const secret of [PASS, ana.recovery, ana.copy().split('=')[1]!]) assert.ok(!dump.includes(secret));

  await ana.call('POST', '/auth/logout');
  assert.equal((await ana.call('GET', '/me')).body, null);
  assert.equal((await ana.call('POST', '/auth/login', { username: '@Ana', password: PASS })).status, 200);
});

test('frena los intentos de adivinar la contraseña', async () => {
  const { browser, join } = setup();
  await join('ana');
  const b = browser();
  const tries = await Promise.all(Array.from({ length: 11 }, () => b.call('POST', '/auth/login', { username: 'ana', password: 'mala-mala' })));
  assert.deepEqual(tries.map((t) => t.status), [...Array(10).fill(401), 429]);
});

test('el código de recuperación sirve una vez y cierra las demás sesiones', async () => {
  const { browser, join } = setup();
  const ana = await join('ana');
  const b = browser();
  const data = { username: 'ana', code: ana.recovery.toLowerCase(), password: 'otra-clave-larga' };
  assert.equal((await b.call('POST', '/auth/recover', { ...data, code: 'AAAA' })).status, 401);
  const done = await b.call('POST', '/auth/recover', data);
  assert.equal(done.status, 200);
  assert.notEqual(done.body.recoveryCode, ana.recovery);
  assert.equal((await ana.call('GET', '/me')).body, null);
  assert.equal((await b.call('POST', '/auth/recover', data)).status, 401);
});

test('amistad por solicitud: solo la acepta quien la recibe', async () => {
  const { join } = setup();
  const [ana, luis] = [await join('ana'), await join('luis')];
  assert.equal((await ana.call('POST', '/friends', { username: 'nadie' })).status, 404);
  assert.equal((await ana.call('POST', '/friends', { username: 'ana' })).status, 400);
  await ana.call('POST', '/friends', { username: 'luis' });
  assert.equal((await ana.call('POST', `/friends/${luis.id}/accept`)).status, 404);
  assert.equal((await luis.call('GET', '/friends')).body.incoming[0].username, 'ana');
  assert.equal((await luis.call('POST', `/friends/${ana.id}/accept`)).body.friends[0].username, 'ana');
  assert.equal((await ana.call('GET', '/friends')).body.friends[0].username, 'luis');
  assert.deepEqual((await ana.call('DELETE', `/friends/${luis.id}`)).body, { friends: [], incoming: [], outgoing: [], groups: [] });
});

test('solicitudes cruzadas y enlace de amistad', async () => {
  const { join, browser } = setup();
  const [ana, luis, eva] = [await join('ana'), await join('luis'), await join('eva')];
  await ana.call('POST', '/friends', { username: 'luis' });
  assert.equal((await luis.call('POST', '/friends', { username: 'ana' })).body.friends.length, 1);

  assert.deepEqual((await browser().call('GET', `/invites/${ana.code}`)).body, { name: 'ana', username: 'ana' });
  assert.equal((await browser().call('POST', `/invites/${ana.code}`)).status, 401);
  assert.equal((await eva.call('POST', `/invites/${ana.code}`)).body.friends[0].username, 'ana');
  await ana.call('POST', '/me/friend-code');
  assert.equal((await browser().call('GET', `/invites/${ana.code}`)).status, 404);
});

test('solo se añade a amigos, y les aparece en sus cuentas', async () => {
  const { join, browser } = setup();
  const [ana, luis, eva] = [await join('ana'), await join('luis'), await join('eva')];
  await luis.call('POST', `/invites/${ana.code}`);
  const create = { title: 'Bar', personName: 'ana', items };
  assert.equal((await ana.call('POST', '/bills', { ...create, friendIds: [eva.id] })).status, 403);
  assert.equal((await browser().call('POST', '/bills', { ...create, friendIds: [luis.id] })).status, 401);

  const { id } = (await ana.call('POST', '/bills', { ...create, friendIds: [luis.id] })).body;
  assert.deepEqual((await luis.call('GET', '/me/bills')).body.map((b: any) => [b.id, b.cents, b.people]), [[id, 700, ['ana', 'luis']]]);
  assert.deepEqual((await eva.call('GET', '/me/bills')).body, []);
  assert.equal((await ana.call('POST', `/bills/${id}/people`, { userId: eva.id })).status, 403);
  assert.equal((await browser().call('POST', `/bills/${id}/people`, { userId: luis.id })).status, 401);
  // Añadir dos veces no duplica.
  assert.equal((await ana.call('POST', `/bills/${id}/people`, { userId: luis.id })).body.bill.people.length, 2);
});

test('sin cuenta se puede todo con el enlace, y guardarla después', async () => {
  const { join, browser } = setup();
  const guest = browser();
  const { id, personId } = (await guest.call('POST', '/bills', { title: 'Bar', personName: 'Ana', items })).body;
  const other = browser();
  const joined = await other.call('POST', `/bills/${id}/people`, { name: 'Luis' });
  assert.equal(joined.status, 201);
  assert.equal(joined.body.bill.people[1].userId, null);
  assert.equal((await other.call('PUT', `/bills/${id}/people/${personId}/link`)).status, 401);

  const ana = await join('ana');
  assert.equal((await ana.call('PUT', `/bills/${id}/people/${personId}/link`)).status, 200);
  assert.equal((await ana.call('GET', '/me/bills')).body.length, 1);
  const luis = await join('luis');
  assert.equal((await luis.call('PUT', `/bills/${id}/people/${personId}/link`)).status, 409);
  assert.equal((await ana.call('PUT', `/bills/${id}/people/${joined.body.personId}/link`)).status, 409);
});

test('borrar el usuario conserva la cuenta compartida', async () => {
  const { join } = setup();
  const ana = await join('ana');
  const { id } = (await ana.call('POST', '/bills', { title: 'Bar', personName: 'Ana', items })).body;
  assert.equal((await ana.call('POST', '/me/delete', { password: 'no-es-esta' })).status, 400);
  assert.equal((await ana.call('POST', '/me/delete', { password: PASS })).status, 200);
  assert.equal((await ana.call('GET', '/me')).body, null);
  assert.deepEqual((await ana.call('GET', `/bills/${id}`)).body.people.map((p: any) => [p.name, p.userId]), [['Ana', null]]);
});

test('actualiza una base de datos de la primera versión', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tiqlit-'));
  try {
    const old = new DatabaseSync(join(dir, 'a.db'));
    old.exec(`CREATE TABLE bills (id TEXT PRIMARY KEY, title TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1, payer_id INTEGER, created_at INTEGER NOT NULL) STRICT;
      CREATE TABLE people (id INTEGER PRIMARY KEY, bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE, name TEXT NOT NULL) STRICT;
      INSERT INTO bills VALUES ('x', 'Bar', 1, 1, 1); INSERT INTO people VALUES (1, 'x', 'Ana');`);
    old.close();
    for (let i = 0; i < 2; i++) {
      const store = new Store(join(dir, 'a.db'));
      assert.deepEqual(store.getBill('x')!.people, [{ id: 1, name: 'Ana', userId: null, paid: null }]);
      store.close();
    }
  } finally { rmSync(dir, { recursive: true }); }
});

test('grupos: privados, solo con amigos y al día si la amistad termina', async () => {
  const { join } = setup();
  const [ana, luis, eva] = [await join('ana'), await join('luis'), await join('eva')];
  await luis.call('POST', `/invites/${ana.code}`);
  assert.equal((await ana.call('POST', '/groups', { name: 'Piso', memberIds: [luis.id, eva.id] })).status, 403);
  assert.equal((await ana.call('POST', '/groups', { name: 'Piso', memberIds: [] })).status, 400);
  const [group] = (await ana.call('POST', '/groups', { name: 'Piso', memberIds: [luis.id, luis.id] })).body.groups;
  assert.deepEqual([group.name, group.memberIds], ['Piso', [luis.id]]);

  assert.deepEqual((await luis.call('GET', '/friends')).body.groups, []);
  assert.equal((await luis.call('PUT', `/groups/${group.id}`, { name: 'Mío', memberIds: [ana.id] })).status, 404);
  await luis.call('DELETE', `/groups/${group.id}`);
  assert.equal((await ana.call('PUT', `/groups/${group.id}`, { name: 'Casa', memberIds: [luis.id] })).body.groups[0].name, 'Casa');

  await luis.call('DELETE', `/friends/${ana.id}`);
  assert.deepEqual((await ana.call('GET', '/friends')).body.groups[0].memberIds, []);
  assert.deepEqual((await ana.call('DELETE', `/groups/${group.id}`)).body.groups, []);
});

test('un invitado con el mismo nombre se vincula en vez de repetirse', async () => {
  const { join, browser } = setup();
  const [ana, luis, eva] = [await join('ana'), await join('luis'), await join('eva')];
  await luis.call('POST', `/invites/${ana.code}`);
  const { id, personId } = (await browser().call('POST', '/bills', { title: 'Bar', personName: 'Ana', items })).body;
  const guest = (await browser().call('POST', `/bills/${id}/people`, { name: 'Luis' })).body.personId;
  const people = `/bills/${id}/people`;

  // Solo uno mismo o sus amigos, y solo sobre invitados.
  assert.equal((await ana.call('POST', people, { userId: eva.id, personId: guest })).status, 403);
  assert.equal((await ana.call('POST', people, { userId: ana.id, personId: 1 })).status, 404);
  assert.equal((await ana.call('POST', people, { userId: ana.id, personId })).body.personId, personId);
  assert.equal((await eva.call('POST', people, { userId: eva.id, personId })).status, 409);
  const done = (await ana.call('POST', people, { userId: luis.id, personId: guest })).body.bill.people;
  assert.deepEqual(done.map((p: any) => [p.name, p.userId]), [['Ana', ana.id], ['Luis', luis.id]]);
  assert.equal((await luis.call('GET', '/me/bills')).body.length, 1);
});
