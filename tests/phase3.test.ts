import { addStatement, AccountSettingsError, updateAccountSettings } from '../src/application/accounts';
import { setAssigned } from '../src/application/budget';
import { completeOnboarding } from '../src/application/onboarding';
import { reconcileAccount, saveDraft } from '../src/application/transactions';
import { backupFileName, backupStatus, BackupError, createBackup, parseBackup, restoreBackup } from '../src/data/backup/backup';
import { transactionsToCsv } from '../src/data/backup/csv';
import { FinanzasDB, SCHEMA_VERSION } from '../src/data/db';
import { getBalances } from '../src/data/repositories/accountsRepo';
import { getAllSettings } from '../src/data/repositories/settingsRepo';
import { sampleAnswers, seqDeps } from './fixtures';

let db: FinanzasDB;
let n = 0;
const ids: Record<string, string> = {};
const deps = () => seqDeps(`x${Math.random()}`);

beforeEach(async () => {
  db = new FinanzasDB(`p3-${++n}-${Date.now()}`);
  await completeOnboarding(db, sampleAnswers(), seqDeps('s'));
  for (const a of await db.accounts.toArray()) ids[a.name] = a.id;
  for (const c of await db.categories.toArray()) ids[c.name] = c.id;
});
afterEach(async () => {
  db.close();
  await db.delete();
});

async function fillData() {
  await setAssigned(db, '2026-12', ids['Mercado']!, 500_000);
  await saveDraft(db, { kind: 'expense', accountId: ids['TC Nu']!, categoryId: ids['Mercado']!, amount: 100_000, date: '2026-12-14', payee: 'Éxito; "Calle 80"' }, {}, deps());
  await saveDraft(db, { kind: 'transfer', fromAccountId: ids['Cuenta Nu']!, toAccountId: ids['TC Nu']!, amount: 50_000, date: '2026-12-14' }, { withGmf: true }, deps());
  await reconcileAccount(db, ids['Nequi']!, '2026-12-14', 290_000, deps());
  await addStatement(db, ids['TC Nu']!, { cutoffDate: '2026-11-25', dueDate: '2026-12-16', totalPayment: 1_200_000, minimumPayment: 150_000 }, () => 'st1');
}

describe('respaldo JSON', () => {
  it('ida y vuelta sin perder nada', async () => {
    await fillData();
    const backup = await createBackup(db, new Date('2026-12-14T15:00:00Z'));
    expect(backup).toMatchObject({ app: 'finanzas-ynab', schemaVersion: SCHEMA_VERSION });
    const text = JSON.stringify(backup);

    const other = new FinanzasDB(`p3-restore-${n}`);
    await restoreBackup(other, parseBackup(text));
    for (const table of ['accounts', 'categoryGroups', 'categories', 'monthBudgets', 'transactions', 'reconciliations', 'statements'] as const) {
      const canon = (r: object) => JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a], [b]) => a.localeCompare(b))));
      const sortById = (rows: object[]) => JSON.stringify(rows.map(canon).sort());
      expect(sortById(await other[table].toArray())).toBe(sortById(await db[table].toArray()));
    }
    expect(await getBalances(other)).toEqual(await getBalances(db));
    expect((await getAllSettings(other)).onboardingCompleted).toBe(true);
    other.close();
    await other.delete();
  });

  it('restaurar reemplaza los datos actuales', async () => {
    const backup = await createBackup(db);
    await fillData();
    await restoreBackup(db, parseBackup(JSON.stringify(backup)));
    expect(await db.transactions.where('kind').equals('expense').count()).toBe(0);
    expect(await db.statements.count()).toBe(0);
  });

  it.each([
    ['no es JSON', '{nope', 'no es JSON'],
    ['otra app', JSON.stringify({ app: 'otra', data: {} }), 'no es un respaldo de esta app'],
    ['dañado', JSON.stringify({ app: 'finanzas-ynab', schemaVersion: 1, exportedAt: '', data: { accounts: 'x' } }), 'dañado'],
  ])('rechaza archivos inválidos: %s', (_, text, message) => {
    expect(() => parseBackup(text)).toThrow(message);
  });

  it('rechaza respaldos de una versión más nueva', async () => {
    const b = await createBackup(db);
    expect(() => parseBackup(JSON.stringify({ ...b, schemaVersion: SCHEMA_VERSION + 1 }))).toThrow('versión más nueva');
  });

  it('rechaza respaldos con referencias rotas o transferencias incompletas', async () => {
    await fillData();
    const b = await createBackup(db);
    const clone = () => structuredClone(b);
    const orphanTx = clone();
    orphanTx.data.transactions[0]!.accountId = 'nada';
    expect(() => parseBackup(JSON.stringify(orphanTx))).toThrow(BackupError);
    const brokenPair = clone();
    brokenPair.data.transactions = brokenPair.data.transactions.filter((t, i, all) => !(t.transferPairId && all.findIndex((x) => x.transferPairId === t.transferPairId) === i));
    expect(() => parseBackup(JSON.stringify(brokenPair))).toThrow('transferencia incompleta');
    const dup = clone();
    dup.data.accounts.push(dup.data.accounts[0]!);
    expect(() => parseBackup(JSON.stringify(dup))).toThrow('repetidos');
    const badCat = clone();
    badCat.data.monthBudgets.push({ month: '2026-12', categoryId: 'nada', assigned: 1 });
    expect(() => parseBackup(JSON.stringify(badCat))).toThrow(BackupError);
    const badDecimal = clone();
    badDecimal.data.transactions[0]!.amount = 1.5;
    expect(() => parseBackup(JSON.stringify(badDecimal))).toThrow('dañado');
  });

  it('un error al restaurar no deja la base a medias', async () => {
    await fillData();
    const before = await db.transactions.count();
    const b = await createBackup(db);
    b.data.accounts.push({ ...b.data.accounts[0]! }); // id duplicado: falla en bulkAdd
    await expect(restoreBackup(db, b)).rejects.toThrow();
    expect(await db.transactions.count()).toBe(before);
  });

  it('estado del respaldo y nombre de archivo', () => {
    expect(backupStatus(null, '2026-12-14', 7)).toEqual({ daysSince: null, overdue: true });
    expect(backupStatus('2026-12-10T15:00:00Z', '2026-12-14', 7)).toEqual({ daysSince: 4, overdue: false });
    expect(backupStatus('2026-12-01T15:00:00Z', '2026-12-14', 7)).toEqual({ daysSince: 13, overdue: true });
    // 11 p. m. en Bogotá del 13 = 04:00 UTC del 14 → cuenta como el 13
    expect(backupStatus('2026-12-14T04:00:00Z', '2026-12-14', 7).daysSince).toBe(1);
    expect(backupFileName('2026-12-14')).toBe('finanzas-respaldo-2026-12-14.json');
  });
});

describe('exportar CSV', () => {
  it('formato para Excel en español, con tildes, comillas y montos enteros', async () => {
    await fillData();
    const csv = transactionsToCsv(await db.transactions.toArray(), await db.accounts.toArray(), await db.categories.toArray());
    expect(csv.startsWith('﻿Fecha;Tipo;Cuenta;Categoría;Contraparte;Descripción;Monto;Estado\r\n')).toBe(true);
    expect(csv).toContain('2026-12-14;Gasto;TC Nu;Mercado;;"Éxito; ""Calle 80""";-100000;Registrado');
    expect(csv).toContain(';Transferencia;Cuenta Nu;;TC Nu;;-50000;');
    expect(csv).toContain('Costo financiero;Cuenta Nu;4x1000 (GMF);;4x1000;-200;');
    expect(csv).toContain('Saldo inicial;Nequi;Por Asignar;;Saldo inicial;300000;Conciliado');
    expect(csv).toContain('Ajuste;Nequi;Por Asignar;;Ajuste de conciliación;-10000;Conciliado');
  });
  it('neutraliza fórmulas de Excel en textos', () => {
    const csv = transactionsToCsv([{ id: '1', accountId: 'a', date: '2026-12-14', amount: -5, kind: 'expense', payee: '=HYPERLINK("x")', cleared: 'cleared', createdAt: '', updatedAt: '' }], [], []);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('ajustes de cuentas y extractos', () => {
  it('actualiza y borra datos opcionales', async () => {
    await updateAccountSettings(db, ids['TC Nu']!, { creditLimit: 6_000_000, dueDay: 6, name: ' TC Nu Oro ' });
    expect(await db.accounts.get(ids['TC Nu']!)).toMatchObject({ creditLimit: 6_000_000, dueDay: 6, name: 'TC Nu Oro' });
    await updateAccountSettings(db, ids['Davivienda Ahorros']!, { rateEA: 0.02 });
    await updateAccountSettings(db, ids['Davivienda Ahorros']!, { rateEA: undefined });
    expect(await db.accounts.get(ids['Davivienda Ahorros']!)).not.toHaveProperty('rateEA');
  });
  it.each([
    [{ name: ' ' }], [{ rateEA: 2 }], [{ creditLimit: -1 }], [{ dueDay: 0 }], [{ statementDay: 40 }], [{ installmentsRemaining: 1.5 }],
  ])('rechaza %o', async (patch) => {
    await expect(updateAccountSettings(db, ids['TC Nu']!, patch)).rejects.toBeInstanceOf(AccountSettingsError);
  });
  it('cuenta inexistente', async () => {
    await expect(updateAccountSettings(db, 'nada', { dueDay: 1 })).rejects.toBeInstanceOf(AccountSettingsError);
  });
  it('extractos: solo tarjetas y con datos coherentes', async () => {
    const ok = { cutoffDate: '2026-11-25', dueDate: '2026-12-16', totalPayment: 100, minimumPayment: 10 };
    await addStatement(db, ids['TC Nu']!, ok);
    await expect(addStatement(db, ids['Addi']!, ok)).rejects.toBeInstanceOf(AccountSettingsError);
    await expect(addStatement(db, ids['TC Nu']!, { ...ok, minimumPayment: 200 })).rejects.toThrow('mínimo');
    await expect(addStatement(db, ids['TC Nu']!, { ...ok, dueDate: '2026-11-01' })).rejects.toThrow('posterior');
    await expect(addStatement(db, ids['TC Nu']!, { ...ok, cutoffDate: 'x' })).rejects.toThrow('Fechas');
    await expect(addStatement(db, ids['TC Nu']!, { ...ok, totalPayment: -1 })).rejects.toThrow('Montos');
  });
});
