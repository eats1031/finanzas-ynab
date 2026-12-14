import { createContext, useContext, type ReactNode } from 'react';
import { getDb, type FinanzasDB } from '../data/db';

const DbContext = createContext<FinanzasDB | null>(null);

export function DbProvider({ db, children }: { db?: FinanzasDB; children: ReactNode }) {
  return <DbContext.Provider value={db ?? getDb()}>{children}</DbContext.Provider>;
}

export function useDb(): FinanzasDB {
  const db = useContext(DbContext);
  if (!db) throw new Error('useDb debe usarse dentro de <DbProvider>');
  return db;
}
