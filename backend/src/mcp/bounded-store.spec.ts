import { BoundedStore } from './bounded-store';

describe('BoundedStore', () => {
  it('returns live entries and drops expired ones on read', () => {
    const store = new BoundedStore<{ expiresAt: number }>(2);
    store.put('live', { expiresAt: 100 }, 0);
    store.put('old', { expiresAt: 10 }, 0);
    expect(store.get('live', 5)).toEqual({ expiresAt: 100 });
    expect(store.get('old', 10)).toBeUndefined();
    expect(store.get('missing', 0)).toBeUndefined();
  });

  it('take removes the entry so a second take finds nothing', () => {
    const store = new BoundedStore<{ expiresAt: number }>(2);
    store.put('once', { expiresAt: 100 }, 0);
    expect(store.take('once', 1)).toEqual({ expiresAt: 100 });
    expect(store.take('once', 1)).toBeUndefined();
    expect(store.take('never', 1)).toBeUndefined();
  });

  it('prunes expired entries before refusing a put at capacity', () => {
    const store = new BoundedStore<{ expiresAt: number }>(1);
    expect(store.put('a', { expiresAt: 10 }, 0)).toBe(true);
    expect(store.put('b', { expiresAt: 100 }, 20)).toBe(true);
    expect(store.put('c', { expiresAt: 100 }, 20)).toBe(false);
    expect(store.get('b', 20)).toEqual({ expiresAt: 100 });
  });
});
