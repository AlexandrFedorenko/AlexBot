import axios from 'axios';
import { config } from '../config/env';

/**
 * Planetary Kp-index forecast from NOAA SWPC (free, no key).
 * Supports both the current object format and the legacy header-row format.
 */
const KP_FORECAST_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json';

export interface KpPoint {
  time: Date;
  kp: number;
  kind: 'observed' | 'estimated' | 'predicted';
}

export interface KpDay {
  /** YYYY-MM-DD in the bot timezone */
  date: string;
  maxKp: number;
  /** Local hours (HH:00) with Kp >= 5 */
  stormHours: string[];
}

let cache: { at: number; points: KpPoint[] } | null = null;
const CACHE_MS = 30 * 60 * 1000;

function parseTime(value: string): Date {
  // NOAA times are UTC, e.g. "2026-02-19T00:00:00" or "2026-02-19 00:00:00"
  return new Date(`${value.replace(' ', 'T').replace(/Z?$/, '')}Z`);
}

export function parseKpForecast(raw: unknown): KpPoint[] {
  if (!Array.isArray(raw)) return [];

  // Legacy format: first row is the header
  if (Array.isArray(raw[0])) {
    const [header, ...rows] = raw as string[][];
    const iTime = header.indexOf('time_tag');
    const iKp = header.indexOf('kp');
    const iKind = header.indexOf('observed');
    return rows.map((row) => ({
      time: parseTime(String(row[iTime])),
      kp: Number(row[iKp]),
      kind: String(row[iKind]) as KpPoint['kind'],
    }));
  }

  return (raw as Record<string, unknown>[]).map((row) => ({
    time: parseTime(String(row.time_tag)),
    kp: Number(row.kp),
    kind: String(row.observed) as KpPoint['kind'],
  }));
}

export async function getKpForecast(): Promise<KpPoint[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.points;
  const { data } = await axios.get(KP_FORECAST_URL, { timeout: 15000 });
  const points = parseKpForecast(data).filter((p) => !Number.isNaN(p.kp) && !Number.isNaN(p.time.getTime()));
  cache = { at: Date.now(), points };
  return points;
}

function localParts(date: Date): { day: string; hour: string } {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: `${parts.hour === '24' ? '00' : parts.hour}:00` };
}

/**
 * Group Kp points into local days starting today (max 3 days).
 */
export function groupByDay(points: KpPoint[], now: Date = new Date()): KpDay[] {
  const today = localParts(now).day;
  const days = new Map<string, KpDay>();

  for (const point of points) {
    const { day, hour } = localParts(point.time);
    if (day < today) continue;
    const entry = days.get(day) || { date: day, maxKp: 0, stormHours: [] };
    entry.maxKp = Math.max(entry.maxKp, point.kp);
    if (point.kp >= 5) entry.stormHours.push(hour);
    days.set(day, entry);
  }

  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
}

/** Locale key for a Kp level. */
export function kpLevelKey(kp: number): string {
  if (kp >= 9) return 'magnetic.level_g5';
  if (kp >= 8) return 'magnetic.level_g4';
  if (kp >= 7) return 'magnetic.level_g3';
  if (kp >= 6) return 'magnetic.level_g2';
  if (kp >= 5) return 'magnetic.level_g1';
  if (kp >= 4) return 'magnetic.level_active';
  if (kp >= 3) return 'magnetic.level_unsettled';
  return 'magnetic.level_quiet';
}
