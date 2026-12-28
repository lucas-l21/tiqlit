import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';

export const fail = (status: 400 | 401 | 403 | 404 | 409 | 429, message: string): never => {
  throw new HTTPException(status, { message });
};

export async function body(c: Context): Promise<Record<string, unknown>> {
  const data = await c.req.json().catch(() => null);
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : fail(400, 'Petición no válida.');
}

export function text(value: unknown, max: number, label: string): string {
  const clean = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!clean) fail(400, `Falta ${label}.`);
  return clean.slice(0, max);
}
