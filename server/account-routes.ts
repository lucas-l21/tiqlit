import { Hono } from 'hono';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { MIN_PASSWORD, USERNAME } from '../shared/account.ts';
import type { Accounts } from './accounts.ts';
import { SESSION_DAYS } from './accounts.ts';
import { body, fail, text } from './http.ts';
import { RateLimit } from './rate-limit.ts';

const COOKIE = 'tiqlit_session';

export const currentUser = (c: Context, accounts: Accounts) => accounts.me(getCookie(c, COOKIE));

export function accountRoutes(accounts: Accounts, clientIp: (c: Context) => string) {
  const app = new Hono();
  const minutes = 60_000;
  const perIp = new RateLimit(60, 15 * minutes);
  const perUser = new RateLimit(10, 15 * minutes);

  const username = (value: unknown) => {
    const clean = typeof value === 'string' ? value.trim().toLowerCase().replace(/^@/, '') : '';
    return USERNAME.test(clean) ? clean : fail(400, 'El usuario lleva de 3 a 20 letras sin tilde, números o guiones bajos.');
  };
  const password = (value: unknown) => {
    if (typeof value !== 'string' || value.length < MIN_PASSWORD) return fail(400, `La contraseña necesita al menos ${MIN_PASSWORD} caracteres.`);
    return value.length <= 200 ? value : fail(400, 'La contraseña es demasiado larga.');
  };
  const limitIp = (c: Context) => perIp.allow(clientIp(c)) || fail(429, 'Demasiados intentos. Espera unos minutos.');
  const limitUser = (c: Context, name: string) => {
    limitIp(c);
    const key = `${clientIp(c)} ${name}`;
    if (!perUser.allow(key)) fail(429, 'Demasiados intentos. Espera unos minutos.');
    return key;
  };
  const start = (c: Context, userId: number) => {
    const old = getCookie(c, COOKIE);
    if (old) accounts.endSession(old);
    const secure = new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';
    const session = accounts.createSession(userId);
    setCookie(c, COOKIE, session, { httpOnly: true, sameSite: 'Lax', secure, path: '/', maxAge: SESSION_DAYS * 86_400 });
    return accounts.me(session)!;
  };
  const signedIn = (c: Context) => currentUser(c, accounts) ?? fail(401, 'Entra en tu cuenta para hacer esto.');

  app.get('/me', (c) => c.json(currentUser(c, accounts)));
  app.get('/me/bills', (c) => c.json(accounts.bills(signedIn(c).id)));

  app.post('/auth/register', async (c) => {
    limitIp(c);
    const data = await body(c);
    const user = username(data.username);
    const created = await accounts.register(user, text(data.name, 30, 'tu nombre'), password(data.password));
    if (!created) return fail(409, 'Ese usuario ya está cogido.');
    return c.json({ me: start(c, created.userId), recoveryCode: created.recoveryCode }, 201);
  });

  app.post('/auth/login', async (c) => {
    const data = await body(c);
    const user = username(data.username);
    const key = limitUser(c, user);
    const pass = typeof data.password === 'string' ? data.password.slice(0, 200) : '';
    const id = await accounts.login(user, pass);
    if (id === null) return fail(401, 'El usuario o la contraseña no coinciden.');
    perUser.clear(key);
    return c.json({ me: start(c, id) });
  });

  app.post('/auth/recover', async (c) => {
    const data = await body(c);
    const user = username(data.username);
    limitUser(c, user);
    const done = await accounts.recover(user, text(data.code, 40, 'el código'), password(data.password));
    if (!done) return fail(401, 'El usuario o el código no coinciden.');
    return c.json({ me: start(c, done.userId), recoveryCode: done.recoveryCode });
  });

  app.post('/auth/logout', (c) => {
    const session = deleteCookie(c, COOKIE, { path: '/' });
    if (session) accounts.endSession(session);
    return c.json({ ok: true });
  });

  app.post('/me/delete', async (c) => {
    const me = signedIn(c);
    const data = await body(c);
    limitUser(c, me.username);
    if (!(await accounts.deleteUser(me.id, typeof data.password === 'string' ? data.password.slice(0, 200) : ''))) {
      fail(400, 'La contraseña no coincide.');
    }
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.get('/friends', (c) => c.json(accounts.friends(signedIn(c).id)));

  app.post('/friends', async (c) => {
    const me = signedIn(c);
    limitIp(c);
    const other = accounts.byUsername(username((await body(c)).username)) ?? fail(404, 'No hay nadie con ese usuario.');
    if (other.id === me.id) fail(400, 'Ese es tu propio usuario.');
    accounts.requestFriend(me.id, other.id);
    return c.json(accounts.friends(me.id));
  });

  app.post('/friends/:id/accept', (c) => {
    const me = signedIn(c);
    if (!accounts.acceptFriend(me.id, Number(c.req.param('id')))) fail(404, 'Esa solicitud ya no existe.');
    return c.json(accounts.friends(me.id));
  });

  app.delete('/friends/:id', (c) => {
    const me = signedIn(c);
    accounts.removeFriend(me.id, Number(c.req.param('id')));
    return c.json(accounts.friends(me.id));
  });

  const saveGroup = async (c: Context, groupId?: number) => {
    const me = signedIn(c);
    const data = await body(c);
    const { friends, groups } = accounts.friends(me.id);
    const memberIds = Array.isArray(data.memberIds) ? [...new Set(data.memberIds)] : [];
    if (!memberIds.length) fail(400, 'Elige al menos a un amigo.');
    if (!memberIds.every((id) => friends.some((f) => f.id === id))) fail(403, 'En un grupo solo puede haber amigos tuyos.');
    if (groupId === undefined && groups.length >= 30) fail(400, 'Como mucho 30 grupos.');
    if (!accounts.saveGroup(me.id, text(data.name, 30, 'el nombre del grupo'), memberIds as number[], groupId)) {
      fail(404, 'Ese grupo ya no existe.');
    }
    return c.json(accounts.friends(me.id));
  };
  app.post('/groups', (c) => saveGroup(c));
  app.put('/groups/:id', (c) => saveGroup(c, Number(c.req.param('id'))));
  app.delete('/groups/:id', (c) => {
    const me = signedIn(c);
    accounts.removeGroup(me.id, Number(c.req.param('id')));
    return c.json(accounts.friends(me.id));
  });

  app.post('/me/friend-code', (c) => {
    accounts.renewFriendCode(signedIn(c).id);
    return c.json(currentUser(c, accounts));
  });

  const inviter = (c: Context) =>
    accounts.byFriendCode(c.req.param('code') ?? '') ?? fail(404, 'Este enlace de amistad ya no vale. Pide uno nuevo.');
  app.get('/invites/:code', (c) => {
    const { name, username } = inviter(c);
    return c.json({ name, username });
  });
  app.post('/invites/:code', (c) => {
    const me = signedIn(c);
    const other = inviter(c);
    if (other.id === me.id) fail(400, 'Este es tu propio enlace. Pásaselo a otra persona.');
    accounts.befriend(other.id, me.id);
    return c.json(accounts.friends(me.id));
  });

  return app;
}
