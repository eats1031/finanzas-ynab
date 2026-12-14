import type { PersistStatus } from './repositories/settingsRepo';

type StorageLike = Pick<StorageManager, 'persist' | 'persisted'> & Partial<Pick<StorageManager, 'estimate'>>;

function defaultStorage(): StorageLike | undefined {
  return typeof navigator !== 'undefined' ? navigator.storage : undefined;
}

/**
 * Pide al navegador que no borre los datos por falta de espacio o inactividad.
 * En iPhone, las apps instaladas en la pantalla de inicio suelen recibirlo.
 */
export async function ensurePersistentStorage(storage: StorageLike | undefined = defaultStorage()): Promise<PersistStatus> {
  if (!storage || typeof storage.persist !== 'function') return 'unsupported';
  try {
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return 'granted';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function storageUsage(
  storage: StorageLike | undefined = defaultStorage(),
): Promise<{ usage: number; quota: number } | null> {
  if (!storage?.estimate) return null;
  try {
    const { usage = 0, quota = 0 } = await storage.estimate();
    return { usage, quota };
  } catch {
    return null;
  }
}
