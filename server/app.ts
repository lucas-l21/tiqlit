import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { streamSSE } from 'hono/streaming';
import type { BillSummary } from '../shared/account.ts';
import { balanceOf } from '../shared/balance.ts';
import { splitBill } from '../shared/split.ts';
import type { Bill, NewItem } from '../shared/types.ts';
import { accountRoutes, currentUser } from './account-routes.ts';
import { Accounts } from './accounts.ts';
import { body, fail, text } from './http.ts';
import { LIMITS, type NewPerson, type Store } from './store.ts';

function integer(value: unknown, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) fail(400, `${label} no es válido.`);
  return value as number;
}

function parseItems(value: unknown): NewItem[] {
  if (!Array.isArray(value)) return fail(400, 'Petición no válida.');
  if (value.length > LIMITS.items) return fail(400, `Como mucho ${LIMITS.items} platos por cuenta.`);
  return value.map((raw) => ({
    name: text(raw?.name, 80, 'el nombre de un plato'),
    qty: integer(raw?.qty, 1, 99, 'La cantidad'),
    cents: integer(raw?.cents, -1_000_000, 1_000_000, 'El importe'),
  }));
}

/** Dos personas no pueden llamarse igual: «Ana», «Ana 2»… */
function freeName(name: string, taken: string[]) {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  let candidate = name;
  for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${name} ${i}`;
  return candidate;
}

export function createApp(store: Store, clientIp: (c: Context) => string = () => 'local') {
  const accounts = new Accounts(store.db);
  const app = new Hono();
  const listeners = new Map<string, Set<(bill: Bill) => void>>();

  app.use(
    secureHeaders({
      referrerPolicy: 'no-referrer',
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'blob:', 'data:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    }),
  );
  app.use('/api/*', bodyLimit({ maxSize: 64 * 1024 }));
  app.onError((e, c) => {
    if (e instanceof HTTPException) return c.json({ error: e.message || 'Petición no válida.' }, e.status);
    console.error(e);
    return c.json({ error: 'Algo ha fallado en el servidor.' }, 500);
  });

  const find = (c: Context): Bill =>
    store.getBill(c.req.param('id') ?? '') ?? fail(404, 'Esta cuenta no existe o ya ha caducado.');
  /** Solo se puede meter en una cuenta a alguien que ya es tu amigo. */
  const friendOf = (meId: number, id: unknown) =>
    accounts.friends(meId).friends.find((f) => f.id === id) ?? fail(403, 'Solo puedes añadir así a tus amigos.');
  const personIn = (bill: Bill, id: unknown) =>
    bill.people.find((p) => p.id === id)?.id ?? fail(400, 'Esa persona no está en la cuenta.');
  const itemIn = (bill: Bill, id: string | undefined) =>
    bill.items.find((i) => i.id === Number(id))?.id ?? fail(404, 'Ese plato no está en la cuenta.');
  const publish = (id: string) => {
    const bill = store.getBill(id)!;
    listeners.get(id)?.forEach((send) => send(bill));
    return bill;
  };

  app.route('/api', accountRoutes(accounts, clientIp));

  app.get('/api/me/bills', (c) => {
    const me = currentUser(c, accounts) ?? fail(401, 'Entra en tu cuenta para hacer esto.');
    return c.json(accounts.bills(me.id).map(({ id, createdAt, personId }): BillSummary => {
      const bill = store.getBill(id)!;
      return {
        id, createdAt, title: bill.title,
        cents: bill.items.reduce((sum, i) => sum + i.cents, 0),
        people: bill.people.map((p) => p.name),
        ...balanceOf(bill, bill.people.find((p) => p.id === personId)!),
      };
    }));
  });

  app.post('/api/bills', async (c) => {
    const data = await body(c);
    const items = parseItems(data.items);
    if (!items.length) fail(400, 'Añade al menos un plato.');
    const title = text(data.title, 60, 'el nombre del sitio');
    const me = currentUser(c, accounts);
    const people: NewPerson[] = [{ name: text(data.personName, 30, 'tu nombre'), userId: me?.id ?? null }];
    const friendIds = Array.isArray(data.friendIds) ? [...new Set(data.friendIds)] : [];
    if (friendIds.length >= LIMITS.people) fail(400, `Como mucho ${LIMITS.people} personas por cuenta.`);
    if (friendIds.length && !me) fail(401, 'Entra en tu cuenta para añadir amigos.');
    for (const id of friendIds) {
      const friend = friendOf(me!.id, id);
      people.push({ name: freeName(friend.name, people.map((p) => p.name)), userId: friend.id });
    }
    return c.json(store.createBill(title, items, people), 201);
  });

  app.get('/api/bills/:id', (c) => c.json(find(c)));

  app.post('/api/bills/:id/people', async (c) => {
    const data = await body(c);
    const bill = find(c);
    if (bill.people.length >= LIMITS.people) fail(400, `Como mucho ${LIMITS.people} personas por cuenta.`);
    if (data.userId !== undefined) {
      const me = currentUser(c, accounts) ?? fail(401, 'Entra en tu cuenta para hacer esto.');
      const user = data.userId === me.id ? me : friendOf(me.id, data.userId);
      const already = bill.people.find((p) => p.userId === user.id);
      if (already) return c.json({ personId: already.id, bill });
      // Ya estaba como invitado: se le asigna su usuario en vez de repetirlo.
      if (data.personId !== undefined) {
        const guest = bill.people.find((p) => p.id === data.personId) ?? fail(404, 'Esa persona ya no está en la cuenta.');
        if (guest.userId !== null) fail(409, 'Esa persona ya tiene su propio usuario.');
        store.linkPerson(bill.id, guest.id, user.id);
        return c.json({ personId: guest.id, bill: publish(bill.id) });
      }
      const name = freeName(user.name, bill.people.map((p) => p.name));
      const personId = store.addPerson(bill.id, { name, userId: user.id });
      return c.json({ personId, bill: publish(bill.id) }, 201);
    }
    const name = text(data.name, 30, 'el nombre');
    if (bill.people.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      fail(400, `Ya hay alguien que se llama ${name}. Añade una inicial.`);
    }
    const personId = store.addPerson(bill.id, { name, userId: null });
    return c.json({ personId, bill: publish(bill.id) }, 201);
  });

  app.patch('/api/bills/:id', async (c) => {
    const data = await body(c);
    const bill = find(c);
    const add = parseItems(data.add);
    const fields = parseItems(data.update);
    const update = fields.map((item, i) => ({ ...item, id: (data.update as { id: unknown }[])[i]!.id as number }));
    const exists = (id: unknown) => bill.items.some((i) => i.id === id);
    if (!update.every((i) => exists(i.id))) fail(409, 'Alguien ha quitado un plato que estabas cambiando. Vuelve a abrir la edición.');
    const remove = (Array.isArray(data.remove) ? [...new Set(data.remove)] : []).filter(exists) as number[];
    const count = bill.items.length + add.length - remove.length;
    if (count < 1) fail(400, 'La cuenta necesita al menos un plato.');
    if (count > LIMITS.items) fail(400, `Como mucho ${LIMITS.items} platos por cuenta.`);
    const title = data.title === undefined ? undefined : text(data.title, 60, 'el nombre del sitio');
    store.editBill(bill.id, { title, add, update, remove });
    return c.json(publish(bill.id));
  });

  app.delete('/api/bills/:id/people/:personId', (c) => {
    const bill = find(c);
    const personId = personIn(bill, Number(c.req.param('personId')));
    if (personId === bill.payerId) fail(400, 'Es quien ha pagado. Cambia eso antes de quitarle.');
    store.removePerson(bill.id, personId);
    return c.json(publish(bill.id));
  });

  /** Se guarda el importe, no un sí o no: si la cuenta cambia después, se ve la diferencia. */
  app.put('/api/bills/:id/people/:personId/paid', async (c) => {
    const data = await body(c);
    const bill = find(c);
    const personId = personIn(bill, Number(c.req.param('personId')));
    if (personId === bill.payerId) fail(400, 'Es quien ha pagado la cuenta.');
    if (typeof data.paid !== 'boolean') fail(400, 'Petición no válida.');
    store.setPaid(bill.id, personId, data.paid ? splitBill(bill.items, bill.people).totals.get(personId)! : null);
    return c.json(publish(bill.id));
  });

  /** Quien entró como invitado puede guardar la cuenta en su usuario. */
  app.put('/api/bills/:id/people/:personId/link', (c) => {
    const me = currentUser(c, accounts) ?? fail(401, 'Entra en tu cuenta para hacer esto.');
    const bill = find(c);
    const person = bill.people.find((p) => p.id === Number(c.req.param('personId'))) ?? fail(404, 'Esa persona no está en la cuenta.');
    if (person.userId === me.id) return c.json(bill);
    if (person.userId !== null) fail(409, 'Esa persona ya tiene su propio usuario.');
    if (bill.people.some((p) => p.userId === me.id)) fail(409, 'Ya estás en esta cuenta con otro nombre.');
    store.linkPerson(bill.id, person.id, me.id);
    return c.json(publish(bill.id));
  });

  app.put('/api/bills/:id/payer', async (c) => {
    const data = await body(c);
    const bill = find(c);
    const payerId = personIn(bill, data.personId);
    if (payerId !== bill.payerId) store.setPayer(bill.id, payerId);
    return c.json(publish(bill.id));
  });

  app.put('/api/bills/:id/items/:itemId/shared', async (c) => {
    const data = await body(c);
    const bill = find(c);
    if (typeof data.shared !== 'boolean') fail(400, 'Petición no válida.');
    store.setShared(bill.id, itemIn(bill, c.req.param('itemId')), data.shared as boolean);
    return c.json(publish(bill.id));
  });

  app.put('/api/bills/:id/items/:itemId/claims', async (c) => {
    const data = await body(c);
    const bill = find(c);
    const weight = integer(data.weight, 0, 99, 'La cantidad');
    store.setClaim(bill.id, itemIn(bill, c.req.param('itemId')), personIn(bill, data.personId), weight);
    return c.json(publish(bill.id));
  });

  app.get('/api/bills/:id/events', (c) => {
    const { id } = find(c);
    c.header('X-Accel-Buffering', 'no');
    return streamSSE(c, async (stream) => {
      const send = (bill: Bill) => void stream.writeSSE({ data: JSON.stringify(bill) });
      const group = listeners.get(id) ?? new Set();
      listeners.set(id, group.add(send));
      stream.onAbort(() => {
        group.delete(send);
        if (group.size === 0 && listeners.get(id) === group) listeners.delete(id);
      });
      // Estado completo al conectar: una reconexión nunca se queda atrás.
      const now = store.getBill(id);
      if (now) send(now);
      while (!stream.aborted) {
        await stream.sleep(25_000);
        await stream.writeSSE({ event: 'ping', data: '' });
      }
    });
  });

  app.all('/api/*', (c) => c.json({ error: 'No encontrado.' }, 404));
  return app;
}
