import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../server/app.ts';
import { Store } from '../server/store.ts';
import type { Bill } from '../shared/types.ts';

function setup() {
  const store = new Store(':memory:');
  const app = createApp(store);
  const call = async (method: string, path: string, data?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const create = async () =>
    (await call('POST', '/api/bills', {
      title: 'Bar', personName: 'Ana',
      items: [{ name: 'Cañas', qty: 2, cents: 500 }, { name: 'Bravas', qty: 1, cents: 700 }],
    })).body as { id: string; personId: number };
  return { store, app, call, create };
}

test('crear, unirse, apuntarse y compartir', async () => {
  const { call, create } = setup();
  const { id, personId } = await create();
  const joined = await call('POST', `/api/bills/${id}/people`, { name: 'Luis' });
  assert.equal(joined.status, 201);

  const bill = (await call('GET', `/api/bills/${id}`)).body as Bill;
  assert.equal(bill.payerId, personId);
  const [beers, bravas] = bill.items;
  await call('PUT', `/api/bills/${id}/items/${beers!.id}/claims`, { personId, weight: 2 });
  await call('PUT', `/api/bills/${id}/items/${beers!.id}/claims`, { personId: joined.body.personId, weight: 1 });
  await call('PUT', `/api/bills/${id}/items/${beers!.id}/claims`, { personId, weight: 0 });
  const last = (await call('PUT', `/api/bills/${id}/items/${bravas!.id}/shared`, { shared: true })).body as Bill;
  assert.deepEqual(last.items[0]!.claims, [{ personId: joined.body.personId, weight: 1 }]);
  assert.equal(last.items[1]!.shared, true);
  assert.ok(last.rev > bill.rev);
});

test('no se puede tocar una cuenta con datos de otra', async () => {
  const { call, create } = setup();
  const a = await create();
  const b = await create();
  const itemB = ((await call('GET', `/api/bills/${b.id}`)).body as Bill).items[0]!.id;
  assert.equal((await call('PUT', `/api/bills/${a.id}/items/${itemB}/claims`, { personId: a.personId, weight: 1 })).status, 404);
  assert.equal((await call('PUT', `/api/bills/${a.id}/payer`, { personId: b.personId })).status, 400);
});

test('rechaza datos no válidos', async () => {
  const { call, create } = setup();
  const { id } = await create();
  const bad = [
    {}, { title: 'x', personName: 'Ana', items: [] },
    { title: 'x', personName: 'Ana', items: [{ name: 'a', qty: 1, cents: 1.5 }] },
    { title: 'x', personName: ' ', items: [{ name: 'a', qty: 1, cents: 1 }] },
    { title: 'x', personName: 'Ana', items: [null] },
  ];
  for (const data of bad) assert.equal((await call('POST', '/api/bills', data)).status, 400);
  assert.equal((await call('POST', `/api/bills/${id}/people`, { name: 'ANA' })).status, 400);
  assert.equal((await call('GET', '/api/bills/no-existe')).status, 404);
});

test('las cuentas caducan', async () => {
  const { store, create } = setup();
  const { id } = await create();
  store.deleteExpired(Date.now() + 29 * 86_400_000);
  assert.ok(store.getBill(id));
  store.deleteExpired(Date.now() + 31 * 86_400_000);
  assert.equal(store.getBill(id), null);
});

test('los cambios llegan en directo', async () => {
  const { app, call, create } = setup();
  const { id } = await create();
  const abort = new AbortController();
  const res = await app.request(`/api/bills/${id}/events`, { signal: abort.signal });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  assert.match((await reader.read()).value!, /"title":"Bar"/);
  await call('POST', `/api/bills/${id}/people`, { name: 'Luis' });
  assert.match((await reader.read()).value!, /Luis/);
  await reader.cancel();
});

test('editar: cambia, añade y quita sin perder lo ya marcado', async () => {
  const { call, create } = setup();
  const { id, personId } = await create();
  const url = `/api/bills/${id}`;
  const [beers, bravas] = ((await call('GET', url)).body as Bill).items;
  await call('PUT', `${url}/items/${beers!.id}/claims`, { personId, weight: 1 });
  const edit = {
    title: 'Bar Pepe', remove: [bravas!.id],
    update: [{ id: beers!.id, name: 'Cañas', qty: 3, cents: 750 }], add: [{ name: 'Pan', qty: 1, cents: 100 }],
  };
  const bill = (await call('PATCH', url, edit)).body as Bill;
  assert.equal(bill.title, 'Bar Pepe');
  assert.deepEqual(bill.items.map((i) => [i.name, i.qty, i.cents, i.claims.length]), [['Cañas', 3, 750, 1], ['Pan', 1, 100, 0]]);

  // Sin título en la petición, se respeta el que haya.
  assert.equal((await call('PATCH', url, { add: [], update: [], remove: [] })).body.title, 'Bar Pepe');

  // Otra persona editaba con la lista antigua.
  const stale = { title: 'x', add: [], remove: [], update: [{ id: bravas!.id, name: 'Bravas', qty: 1, cents: 1 }] };
  assert.equal((await call('PATCH', url, stale)).status, 409);
  assert.equal((await call('PATCH', url, { title: 'x', add: [], update: [], remove: bill.items.map((i) => i.id) })).status, 400);
  assert.equal((await call('PATCH', url, { ...stale, update: [{ id: bill.items[0]!.id, name: '', qty: 1, cents: 1 }] })).status, 400);
  assert.equal(((await call('GET', url)).body as Bill).title, 'Bar Pepe');
});

test('no se editan platos ni personas de otra cuenta', async () => {
  const { call, create } = setup();
  const [a, b] = [await create(), await create()];
  const item = ((await call('GET', `/api/bills/${b.id}`)).body as Bill).items[0]!;
  assert.equal((await call('PATCH', `/api/bills/${a.id}`, { title: 'x', add: [], remove: [], update: [{ ...item, name: 'z' }] })).status, 409);
  await call('PATCH', `/api/bills/${a.id}`, { title: 'x', add: [], update: [], remove: [item.id] });
  assert.equal(((await call('GET', `/api/bills/${b.id}`)).body as Bill).items.length, 2);
  assert.equal((await call('DELETE', `/api/bills/${a.id}/people/${b.personId}`)).status, 400);
});

test('quitar a alguien libera sus platos y su id no se reutiliza', async () => {
  const { call, create } = setup();
  const { id, personId } = await create();
  const url = `/api/bills/${id}`;
  const luis = (await call('POST', `${url}/people`, { name: 'Luis' })).body;
  await call('PUT', `${url}/items/${luis.bill.items[0].id}/claims`, { personId: luis.personId, weight: 2 });
  assert.equal((await call('DELETE', `${url}/people/${personId}`)).status, 400);
  const bill = (await call('DELETE', `${url}/people/${luis.personId}`)).body as Bill;
  assert.deepEqual([bill.people.length, bill.items[0]!.claims], [1, []]);
  const eva = (await call('POST', `${url}/people`, { name: 'Eva' })).body;
  assert.notEqual(eva.personId, luis.personId);
});

test('pagos: guarda el importe y se anulan si cambia quién pagó', async () => {
  const { call, create } = setup();
  const { id, personId } = await create();
  const url = `/api/bills/${id}`;
  const luis = (await call('POST', `${url}/people`, { name: 'Luis' })).body;
  const [beers, bravas] = luis.bill.items;
  await call('PUT', `${url}/items/${beers.id}/claims`, { personId: luis.personId, weight: 2 });
  assert.equal((await call('PUT', `${url}/people/${personId}/paid`, { paid: true })).status, 400);
  const paidOf = (bill: Bill) => bill.people[1]!.paid;
  assert.equal(paidOf((await call('PUT', `${url}/people/${luis.personId}/paid`, { paid: true })).body), 500);
  // Pide algo más después de pagar: lo pagado no cambia.
  assert.equal(paidOf((await call('PUT', `${url}/items/${bravas.id}/claims`, { personId: luis.personId, weight: 1 })).body), 500);
  assert.equal(paidOf((await call('PUT', `${url}/payer`, { personId })).body), 500);
  assert.equal(paidOf((await call('PUT', `${url}/payer`, { personId: luis.personId })).body), null);
});
