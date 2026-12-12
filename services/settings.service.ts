import { db } from './firebase.service';
import { BotSettings, BroadcastAudience, BroadcastOverride } from '../types';
import { BroadcastDefinition } from '../config/broadcasts';

/**
 * Bot settings (broadcast overrides and testers) stored in Firestore
 * in a single document: settings/bot.
 */
const settingsDoc = db.collection('settings').doc('bot');

let cache: BotSettings | null = null;

function normalize(data: Partial<BotSettings> | undefined): BotSettings {
  return {
    testers: Array.isArray(data?.testers) ? data!.testers.map(Number) : [],
    broadcasts: data?.broadcasts && typeof data.broadcasts === 'object' ? data.broadcasts : {},
  };
}

export async function getSettings(forceReload = false): Promise<BotSettings> {
  if (cache && !forceReload) return cache;
  const snapshot = await settingsDoc.get();
  cache = normalize(snapshot.exists ? (snapshot.data() as Partial<BotSettings>) : undefined);
  return cache;
}

async function saveSettings(settings: BotSettings): Promise<void> {
  await settingsDoc.set(settings);
  cache = settings;
}

/**
 * Effective settings of a broadcast (defaults + admin overrides).
 */
export interface ResolvedBroadcast {
  enabled: boolean;
  audience: BroadcastAudience;
  text: string;
  isCustomText: boolean;
}

export function resolveBroadcast(def: BroadcastDefinition, settings: BotSettings): ResolvedBroadcast {
  const override: BroadcastOverride = settings.broadcasts[def.id] || {};
  return {
    enabled: override.enabled ?? true,
    audience: override.audience ?? def.defaultAudience,
    text: override.text ?? def.defaultText,
    isCustomText: typeof override.text === 'string',
  };
}

export async function updateBroadcast(id: string, changes: BroadcastOverride): Promise<void> {
  const settings = await getSettings(true);
  const current = { ...(settings.broadcasts[id] || {}), ...changes };
  // Firestore does not accept undefined values
  (Object.keys(current) as (keyof BroadcastOverride)[]).forEach((key) => {
    if (current[key] === undefined) delete current[key];
  });
  await saveSettings({ ...settings, broadcasts: { ...settings.broadcasts, [id]: current } });
}

export async function resetBroadcastText(id: string): Promise<void> {
  await updateBroadcast(id, { text: undefined });
}

export async function toggleTester(telegramId: number): Promise<boolean> {
  const settings = await getSettings(true);
  const isTester = settings.testers.includes(telegramId);
  const testers = isTester
    ? settings.testers.filter((t) => t !== telegramId)
    : [...settings.testers, telegramId];
  await saveSettings({ ...settings, testers });
  return !isTester;
}
