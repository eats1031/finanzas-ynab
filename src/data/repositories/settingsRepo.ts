import type { OnboardingAnswers } from '../../domain/onboarding/initialState';
import type { FinanzasDB } from '../db';

export type ThemePreference = 'light' | 'dark' | 'system';
export type PersistStatus = 'granted' | 'denied' | 'unsupported';

export interface Settings {
  onboardingCompleted: boolean;
  onboardingAnswers: OnboardingAnswers | null;
  theme: ThemePreference;
  lastBackupAt: string | null;
  backupReminderDays: number;
  persistStatus: PersistStatus | null;
  yieldWithholdingRate: number;
}

export const DEFAULT_SETTINGS: Settings = {
  onboardingCompleted: false,
  onboardingAnswers: null,
  theme: 'system',
  lastBackupAt: null,
  backupReminderDays: 7,
  persistStatus: null,
  yieldWithholdingRate: 0,
};

export async function getSetting<K extends keyof Settings>(db: FinanzasDB, key: K): Promise<Settings[K]> {
  const row = await db.settings.get(key);
  return row ? (row.value as Settings[K]) : DEFAULT_SETTINGS[key];
}

export async function setSetting<K extends keyof Settings>(db: FinanzasDB, key: K, value: Settings[K]): Promise<void> {
  await db.settings.put({ key, value });
}

export async function getAllSettings(db: FinanzasDB): Promise<Settings> {
  const rows = await db.settings.toArray();
  const result: Settings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (row.key in DEFAULT_SETTINGS) (result as unknown as Record<string, unknown>)[row.key] = row.value;
  }
  return result;
}
