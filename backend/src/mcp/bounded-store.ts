export type Expiring = { expiresAt: number };

/**
 * In-memory expiring store with a hard capacity. A full store refuses new
 * entries instead of evicting live ones, so an attacker cannot push out a
 * sign-in that is already in progress.
 */
export class BoundedStore<T extends Expiring> {
  private readonly entries = new Map<string, T>();

  constructor(private readonly capacity: number) {}

  get(key: string, now: number): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  take(key: string, now: number): T | undefined {
    const entry = this.get(key, now);
    this.entries.delete(key);
    return entry;
  }

  put(key: string, value: T, now: number): boolean {
    for (const [existingKey, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(existingKey);
    }
    if (this.entries.size >= this.capacity) return false;
    this.entries.set(key, value);
    return true;
  }
}
