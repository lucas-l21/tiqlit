/** Contador en memoria por clave: basta para un único proceso. */
export class RateLimit {
  private hits = new Map<string, { count: number; until: number }>();
  private max: number;
  private windowMs: number;

  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  allow(key: string, now = Date.now()) {
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.until <= now) this.hits.delete(k);
    const hit = this.hits.get(key);
    if (!hit || hit.until <= now) {
      this.hits.set(key, { count: 1, until: now + this.windowMs });
      return true;
    }
    return ++hit.count <= this.max;
  }

  clear(key: string) {
    this.hits.delete(key);
  }
}
