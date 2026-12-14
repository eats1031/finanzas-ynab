import { completeOnboarding } from '../src/application/onboarding';
import {
  AccountSettingsError, applyYieldUpdate, createAccount, recordLoanPayment, setAccountArchived, updateAccountSettings,
} from '../src/application/accounts';
import { loadBudget, setAssigned } from '../src/application/budget';
import { deleteTransaction, saveDraft } from '../src/application/transactions';
import { createBackup, parseBackup, restoreBackup } from '../src/data/backup/backup';
import { FinanzasDB } from '../src/data/db';
import { getBalances } from '../src/data/repositories/accountsRepo';
import { NewAccountError } from '../src/domain/accounts/newAccount';
import { LoanPaymentError, loanSummary } from '../src/domain/loans/loans';
import { yieldHistory } from '../src/domain/yield/dailyYield';
import { READY_TO_ASSIGN } from '../src/domain/types';
import { sampleAnswers, seqDeps } from './fixtures';

let db: FinanzasDB;
let n = 0;
const ids: Record<string, string> = {};

beforeEach(async () => {
  db = new FinanzasDB(`v2-${++n}-${Date.now()}`);
  await completeOnboarding(db, sampleAnswers(), seqDeps('s'));
  for (const a of await db.accounts.toArray()) ids[a.name] = a.id;
  for (const c of await db.categories.toArray()) ids[c.name] = c.id;
});
afterEach(async () => {
  db.close();
  await db.delete();
});

const deps = () => seqDeps(`x${Math.random()}`);
const month = '2026-12';
const today = '2026-12-14';
const balance = async (id: string) => (await getBalances(db)).get(id) ?? 0;
const budget = async () => (await loadBudget(db, month)).result;

/** Crédito tipo Banco de Bogotá del ejemplo de Edwin (cifras de prueba). */
async function newBogotaLoan(principal = 3_000_000, pending = 3_000_000) {
  return createAccount(db, {
    kind: 'loan', name: '', lender: 'Banco de Bogotá', lenderType: 'entity', monthlyRate: 0.0216,
    principal, pendingBalance: pending, installmentAmount: 1_000_000, dueDay: 10,
  }, today, deps());
}

describe('Mejora 1: agregar, editar y archivar productos', () => {
  it('cuenta de ahorros nueva: su saldo inicial entra a Por Asignar', async () => {
    const before = (await budget()).readyToAssign;
    const acc = await createAccount(db, { kind: 'deposit', name: 'Bancolombia', institution: 'otro', balance: 250_000, rateEA: null }, today, deps());
    expect(await balance(acc.id)).toBe(250_000);
    expect((await budget()).readyToAssign).toBe(before + 250_000);
  });

  it('Cajita nueva hereda entidad y tasa de su cuenta principal', async () => {
    const c = await createAccount(db, { kind: 'pocket', name: 'Viaje 2027', parentAccountId: ids['Cuenta Nu']!, balance: 0, rateEA: null }, today, deps());
    const parent = await db.accounts.get(ids['Cuenta Nu']!);
    expect(c.institution).toBe('nu');
    expect(c.rateEA).toBe(parent!.rateEA);
    expect(await db.transactions.where('accountId').equals(c.id).count()).toBe(0);
  });

  it('tarjeta nueva: deuda negativa, sin categoría, y su reserva de pago en el presupuesto', async () => {
    const before = (await budget()).readyToAssign;
    const tc = await createAccount(db, {
      kind: 'credit_card', name: 'TC Falabella', institution: 'otro', creditLimit: 2_000_000, debt: 300_000, statementDay: 20, dueDay: 5,
    }, today, deps());
    expect(await balance(tc.id)).toBe(-300_000);
    expect((await budget()).readyToAssign).toBe(before);
    const pay = await db.categories.where('linkedAccountId').equals(tc.id).first();
    expect(pay?.name).toBe('Disponible para pagar TC Falabella');
  });

  it('crédito nuevo con todos los datos obligatorios; nombre por defecto con la entidad', async () => {
    const loan = await newBogotaLoan(5_000_000, 4_000_000);
    expect(loan.name).toBe('Crédito Banco de Bogotá');
    expect(loan.type).toBe('loan');
    expect(loan.capitalPaidBefore).toBe(1_000_000);
    expect(await balance(loan.id)).toBe(-4_000_000);
    await expect(createAccount(db, {
      kind: 'loan', name: 'Préstamo tío', lender: '', lenderType: 'person', monthlyRate: 0.01,
      principal: 1_000_000, pendingBalance: 1_000_000, installmentAmount: 0, dueDay: 1,
    }, today, deps())).rejects.toBeInstanceOf(NewAccountError);
  });

  it('nombre repetido se rechaza', async () => {
    await expect(createAccount(db, { kind: 'deposit', name: 'cuenta nu', institution: 'nu', balance: 0, rateEA: null }, today, deps()))
      .rejects.toBeInstanceOf(NewAccountError);
  });

  it('editar tasa, entidad y capital de un crédito', async () => {
    const loan = await newBogotaLoan();
    await updateAccountSettings(db, loan.id, { lender: 'Bogotá', monthlyRate: 0.02, principal: 3_500_000 });
    const after = await db.accounts.get(loan.id);
    expect(after).toMatchObject({ lender: 'Bogotá', monthlyRate: 0.02, principal: 3_500_000 });
    await expect(updateAccountSettings(db, loan.id, { monthlyRate: 0.5 })).rejects.toBeInstanceOf(AccountSettingsError);
  });

  it('renombrar productos (incluidos los del diagnóstico) actualiza su reserva de pago y evita duplicados', async () => {
    await updateAccountSettings(db, ids['TC Nu']!, { name: 'TC Nu Morada personal' });
    expect((await db.accounts.get(ids['TC Nu']!))?.name).toBe('TC Nu Morada personal');
    expect((await db.categories.where('linkedAccountId').equals(ids['TC Nu']!).first())?.name).toBe('Disponible para pagar TC Nu Morada personal');
    await updateAccountSettings(db, ids['Emergencias']!, { name: 'Fondo de emergencia' });
    expect((await db.accounts.get(ids['Emergencias']!))?.name).toBe('Fondo de emergencia');
    await expect(updateAccountSettings(db, ids['TC Davivienda']!, { name: 'tc nu morada personal' })).rejects.toThrow(/otra cuenta con ese nombre/);
    await updateAccountSettings(db, ids['TC Davivienda']!, { name: 'TC Davivienda' }); // mismo nombre: permitido
  });

  it('archivar: exige saldo $ 0 y sin Cajitas activas; reactivar exige la principal activa', async () => {
    const nu = ids['Cuenta Nu']!;
    await expect(setAccountArchived(db, nu, true)).rejects.toThrow(/saldo/);
    const c = await createAccount(db, { kind: 'pocket', name: 'Temporal', parentAccountId: ids['Nequi']!, balance: 0, rateEA: null }, today, deps());
    await setAccountArchived(db, c.id, true);
    expect((await db.accounts.get(c.id))?.closed).toBe(true);
    // la cuenta archivada conserva su historial y puede reactivarse
    await setAccountArchived(db, c.id, false);
    expect((await db.accounts.get(c.id))?.closed).toBe(false);
  });

  it('archivar una tarjeta pagada oculta su reserva de pago', async () => {
    const tc = await createAccount(db, {
      kind: 'credit_card', name: 'TC Vieja', institution: 'otro', creditLimit: 1_000_000, debt: 0, statementDay: 1, dueDay: 15,
    }, today, deps());
    await setAccountArchived(db, tc.id, true);
    expect((await db.categories.where('linkedAccountId').equals(tc.id).first())?.hidden).toBe(true);
    await setAccountArchived(db, tc.id, false);
    expect((await db.categories.where('linkedAccountId').equals(tc.id).first())?.hidden).toBe(false);
  });
});

describe('Mejora 2: Cajitas con entradas, salidas y rendimiento real del día', () => {
  let cajita: string;
  const day = '2026-12-16'; // el saldo inicial del diagnóstico es del 14
  beforeEach(async () => {
    cajita = ids['Emergencias']!;
    // movimientos de días anteriores no cuentan como "hoy"
    await saveDraft(db, { kind: 'transfer', fromAccountId: ids['Cuenta Nu']!, toAccountId: cajita, amount: 100_000, date: '2026-12-15' }, {}, deps());
  });

  it('rendimiento = saldo real − (anterior + entradas − salidas)', async () => {
    // hoy: entra 500.000 y sale 200.000
    await saveDraft(db, { kind: 'transfer', fromAccountId: ids['Cuenta Nu']!, toAccountId: cajita, amount: 500_000, date: day }, {}, deps());
    await saveDraft(db, { kind: 'transfer', fromAccountId: cajita, toAccountId: ids['Cuenta Nu']!, amount: 200_000, date: day }, {}, deps());
    const rtaBefore = (await budget()).readyToAssign;

    const r = await applyYieldUpdate(db, cajita, 4_401_234, day, READY_TO_ASSIGN, deps());
    expect(r.previousBalance).toBe(4_100_000);
    expect(r.inflowsToday).toBe(500_000);
    expect(r.outflowsToday).toBe(200_000);
    expect(r.expectedBalance).toBe(4_400_000);
    expect(r.outcome).toBe('yield');
    expect(r.difference).toBe(1_234);
    expect(r.transaction).toMatchObject({ kind: 'income', incomeType: 'yield', amount: 1_234 });

    expect(await balance(cajita)).toBe(4_401_234);
    expect((await budget()).readyToAssign).toBe(rtaBefore + 1_234);
    // separado del sueldo y de las transferencias
    const h = yieldHistory(await db.transactions.toArray(), day);
    expect(h.entries).toHaveLength(1);
    expect(h.thisMonth).toBe(1_234);
  });

  it('dos actualizaciones el mismo día solo suman lo nuevo', async () => {
    await applyYieldUpdate(db, cajita, 4_101_000, day, READY_TO_ASSIGN, deps());
    const second = await applyYieldUpdate(db, cajita, 4_101_500, day, READY_TO_ASSIGN, deps());
    expect(second.difference).toBe(500);
    expect(await balance(cajita)).toBe(4_101_500);
    expect(yieldHistory(await db.transactions.toArray(), day).total).toBe(1_500);
  });

  it('saldo real menor al esperado: no se registra nada (falta una salida)', async () => {
    await saveDraft(db, { kind: 'transfer', fromAccountId: cajita, toAccountId: ids['Cuenta Nu']!, amount: 50_000, date: day }, {}, deps());
    const count = await db.transactions.count();
    const r = await applyYieldUpdate(db, cajita, 4_000_000, day, READY_TO_ASSIGN, deps());
    expect(r.outcome).toBe('missing');
    expect(r.difference).toBe(-50_000);
    expect(r.transaction).toBeUndefined();
    expect(await db.transactions.count()).toBe(count);
  });

  it('todo cuadra: no se registra nada', async () => {
    const r = await applyYieldUpdate(db, cajita, 4_100_000, day, READY_TO_ASSIGN, deps());
    expect(r.outcome).toBe('none');
    expect(r.transaction).toBeUndefined();
  });

  it('no aplica a tarjetas ni a saldos inválidos', async () => {
    await expect(applyYieldUpdate(db, ids['TC Nu']!, 0, day)).rejects.toBeInstanceOf(AccountSettingsError);
    await expect(applyYieldUpdate(db, cajita, -1, day)).rejects.toBeInstanceOf(AccountSettingsError);
  });
});

describe('Mejora 3: cruce de umbral capital → intereses', () => {
  it('abona a capital hasta cubrirlo, avisa, y luego todo es interés sin saldo negativo', async () => {
    const loan = await newBogotaLoan(3_000_000, 3_000_000);
    const pay = (amount: number, date: string) => recordLoanPayment(db, { loanId: loan.id, fromAccountId: ids['Cuenta Nu']!, amount, date }, deps());

    const p1 = await pay(1_000_000, '2026-12-15');
    expect(p1).toMatchObject({ capital: 1_000_000, interest: 0, capitalJustCovered: false, capitalWasCovered: false });
    await pay(1_000_000, '2026-12-16');
    expect(await balance(loan.id)).toBe(-1_000_000);

    // falta 1.000.000: este pago lo cubre y el excedente ya es interés
    const p3 = await pay(1_200_000, '2026-12-17');
    expect(p3).toMatchObject({ capital: 1_000_000, interest: 200_000, capitalJustCovered: true, capitalWasCovered: false });
    expect(await balance(loan.id)).toBe(0);

    const p4 = await pay(1_000_000, '2026-12-18');
    expect(p4).toMatchObject({ capital: 0, interest: 1_000_000, capitalJustCovered: false, capitalWasCovered: true });
    expect(await balance(loan.id)).toBe(0); // nunca negativo/positivo por error

    const summary = loanSummary((await db.accounts.get(loan.id))!, await balance(loan.id), await db.transactions.toArray());
    expect(summary.capitalCovered).toBe(true);
    expect(summary.capitalPaid).toBe(3_000_000);
    expect(summary.interestPaid).toBe(1_200_000);
    expect(summary.totalPaid).toBe(4_200_000);
    expect(summary.ea).toBeCloseTo(0.2923, 3);
  });

  it('la división que informa el banco se respeta', async () => {
    const loan = await newBogotaLoan();
    const r = await recordLoanPayment(db, {
      loanId: loan.id, fromAccountId: ids['Cuenta Nu']!, amount: 1_000_000, date: today, split: { capital: 935_200, interest: 64_800 },
    }, deps());
    expect(r.capital).toBe(935_200);
    expect(await balance(loan.id)).toBe(-2_064_800);
    const s = loanSummary((await db.accounts.get(loan.id))!, await balance(loan.id), await db.transactions.toArray());
    expect(s.interestPaid).toBe(64_800);
    await expect(recordLoanPayment(db, {
      loanId: loan.id, fromAccountId: ids['Cuenta Nu']!, amount: 1_000_000, date: today, split: { capital: 900_000, interest: 1 },
    }, deps())).rejects.toBeInstanceOf(LoanPaymentError);
  });

  it('el capital consume la reserva de pago y los intereses la categoría Intereses', async () => {
    const loan = await newBogotaLoan(1_000_000, 1_000_000);
    const payCat = (await db.categories.where('linkedAccountId').equals(loan.id).first())!;
    await setAssigned(db, month, payCat.id, 1_000_000);
    await setAssigned(db, month, ids['Intereses']!, 100_000);
    const cashBefore = await balance(ids['Cuenta Nu']!);
    await recordLoanPayment(db, { loanId: loan.id, fromAccountId: ids['Cuenta Nu']!, amount: 1_050_000, date: today }, deps());
    const b = await budget();
    expect(b.categories.get(payCat.id)!.available).toBe(0);
    expect(b.categories.get(ids['Intereses']!)!.available).toBe(50_000);
    expect(await balance(ids['Cuenta Nu']!)).toBe(cashBefore - 1_050_000);
  });

  it('eliminar un pago borra capital e intereses juntos; no se edita', async () => {
    const loan = await newBogotaLoan(500_000, 500_000);
    const r = await recordLoanPayment(db, { loanId: loan.id, fromAccountId: ids['Cuenta Nu']!, amount: 600_000, date: today }, deps());
    expect(r.transactions).toHaveLength(3);
    const interestTx = r.transactions.find((t) => t.kind === 'financial_cost')!;
    await expect(saveDraft(db, { kind: 'expense', accountId: ids['Cuenta Nu']!, categoryId: ids['Mercado']!, amount: 1, date: today }, { editingId: interestTx.id }, deps()))
      .rejects.toThrow(/no se editan/);
    await deleteTransaction(db, interestTx.id);
    expect(await db.transactions.where('paymentGroupId').equals(interestTx.paymentGroupId!).count()).toBe(0);
    expect(await balance(loan.id)).toBe(-500_000);
  });

  it('Addi usa la misma regla y descuenta una cuota', async () => {
    const before = (await db.accounts.get(ids['Addi']!))!.installmentsRemaining!;
    const r = await recordLoanPayment(db, { loanId: ids['Addi']!, fromAccountId: ids['Cuenta Nu']!, amount: 200_000, date: today }, deps());
    expect(r.capital).toBe(200_000);
    expect((await db.accounts.get(ids['Addi']!))!.installmentsRemaining).toBe(before - 1);
  });

  it('no se paga desde una tarjeta', async () => {
    const loan = await newBogotaLoan();
    await expect(recordLoanPayment(db, { loanId: loan.id, fromAccountId: ids['TC Nu']!, amount: 1, date: today }, deps()))
      .rejects.toBeInstanceOf(LoanPaymentError);
  });
});

describe('Respaldo con créditos y rendimientos', () => {
  it('ida y vuelta conserva créditos, grupos de pago y rendimientos', async () => {
    const loan = await newBogotaLoan();
    await recordLoanPayment(db, { loanId: loan.id, fromAccountId: ids['Cuenta Nu']!, amount: 3_100_000, date: today }, deps());
    await applyYieldUpdate(db, ids['Emergencias']!, 4_000_900, today, READY_TO_ASSIGN, deps());
    const backup = parseBackup(JSON.stringify(await createBackup(db)));
    const other = new FinanzasDB(`v2-restore-${Date.now()}`);
    await restoreBackup(other, backup);
    expect(await other.accounts.get(loan.id)).toMatchObject({ type: 'loan', lender: 'Banco de Bogotá', monthlyRate: 0.0216 });
    expect(await other.transactions.where('paymentGroupId').notEqual('').count()).toBe(3);
    expect(yieldHistory(await other.transactions.toArray(), today).total).toBe(900);
    other.close();
    await other.delete();
  });
});
