import admin from 'firebase-admin';
import { db } from './firebase.service';
import { config } from '../config/env';

/**
 * Lightweight usage statistics for the admin.
 *
 * One Firestore document per day: stats_daily/{YYYY-MM-DD} with
 *  - active.{telegramId}: true   (who used the bot that day)
 *  - features.{key}: number      (how many times each feature was opened)
 * The admin's own activity is not counted.
 */

const statsCollection = db.collection('stats_daily');

export function dayKey(date: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(date);
}

export function trackActivity(telegramId: number, feature?: string): void {
  if (!telegramId || telegramId === config.bot.adminId) return;
  const data: Record<string, unknown> = { active: { [telegramId]: true } };
  if (feature) data.features = { [feature]: admin.firestore.FieldValue.increment(1) };
  statsCollection
    .doc(dayKey())
    .set(data, { merge: true })
    .catch((error) => console.error('Stats write failed:', error instanceof Error ? error.message : error));
}

export interface UsageStats {
  activeToday: number;
  active7: number;
  active30: number;
  features7: [string, number][];
}

export async function getUsageStats(): Promise<UsageStats> {
  const days = Array.from({ length: 30 }, (_, i) => dayKey(new Date(Date.now() - i * 24 * 60 * 60 * 1000)));
  const snapshots = await db.getAll(...days.map((d) => statsCollection.doc(d)));
  const data = snapshots.map((s) => (s.exists ? (s.data() as { active?: Record<string, boolean>; features?: Record<string, number> }) : {}));

  const activeIn = (n: number) => new Set(data.slice(0, n).flatMap((d) => Object.keys(d.active || {}))).size;
  const features = new Map<string, number>();
  for (const d of data.slice(0, 7)) {
    for (const [key, count] of Object.entries(d.features || {})) features.set(key, (features.get(key) || 0) + count);
  }

  return {
    activeToday: activeIn(1),
    active7: activeIn(7),
    active30: activeIn(30),
    features7: [...features.entries()].sort((a, b) => b[1] - a[1]),
  };
}
