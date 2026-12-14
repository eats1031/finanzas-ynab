import { ensurePersistentStorage, storageUsage } from '../src/data/persistence';

const storage = (persisted: boolean, persistResult: boolean | Error) => ({
  persisted: vi.fn(async () => persisted),
  persist: vi.fn(async () => {
    if (persistResult instanceof Error) throw persistResult;
    return persistResult;
  }),
  estimate: vi.fn(async () => ({ usage: 1024, quota: 1_000_000 })),
});

describe('almacenamiento persistente', () => {
  it('si ya está concedido no vuelve a pedirlo', async () => {
    const s = storage(true, false);
    expect(await ensurePersistentStorage(s)).toBe('granted');
    expect(s.persist).not.toHaveBeenCalled();
  });
  it('lo pide y reporta el resultado', async () => {
    expect(await ensurePersistentStorage(storage(false, true))).toBe('granted');
    expect(await ensurePersistentStorage(storage(false, false))).toBe('denied');
  });
  it('navegador sin soporte o con error', async () => {
    expect(await ensurePersistentStorage(undefined)).toBe('unsupported');
    expect(await ensurePersistentStorage(storage(false, new Error('x')))).toBe('denied');
  });
  it('uso de espacio', async () => {
    expect(await storageUsage(storage(true, true))).toEqual({ usage: 1024, quota: 1_000_000 });
    expect(await storageUsage(undefined)).toBeNull();
  });
});
