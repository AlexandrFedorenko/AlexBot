import { db } from './firebase.service';
import { DEFAULT_LANG, Lang, isLang } from '../utils/i18n';

/**
 * Per-user preferences stored in Firestore: user_prefs/{telegramId}.
 * Kept separate from the "users" collection so existing data is untouched.
 */
export interface SolarStation {
  lat: number;
  lon: number;
  place: string;
  kwp: number;
  tilt: number;
  /** Open-Meteo convention: 0 = south, -90 = east, 90 = west; 'ew' = east-west split */
  azimuth: number | 'ew';
}

/** Birth data for the Human Design chart */
export interface BirthData {
  date: string; // DD.MM.YYYY
  time: string; // HH:MM, local time at the birth place
  place: string;
  timezone: string; // IANA time zone of the birth place
}

export interface UserPrefs {
  lang?: Lang;
  birthdate?: string; // DD.MM.YYYY
  fullName?: string;
  solar?: SolarStation;
  humanDesign?: BirthData;
  notify?: {
    magnetic?: boolean;
    solar?: boolean;
  };
}

const prefsCollection = db.collection('user_prefs');
const cache = new Map<number, UserPrefs>();

export async function getPrefs(telegramId: number): Promise<UserPrefs> {
  const cached = cache.get(telegramId);
  if (cached) return cached;

  try {
    const snapshot = await prefsCollection.doc(String(telegramId)).get();
    const prefs = (snapshot.exists ? snapshot.data() : {}) as UserPrefs;
    cache.set(telegramId, prefs);
    return prefs;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Failed to load prefs for ${telegramId}:`, message);
    return {};
  }
}

export async function updatePrefs(telegramId: number, changes: Partial<UserPrefs>): Promise<UserPrefs> {
  const current = await getPrefs(telegramId);
  const next: UserPrefs = {
    ...current,
    ...changes,
    notify: { ...(current.notify || {}), ...(changes.notify || {}) },
  };
  await prefsCollection.doc(String(telegramId)).set(next, { merge: true });
  cache.set(telegramId, next);
  return next;
}

export async function getLang(telegramId: number | undefined): Promise<Lang> {
  if (!telegramId) return DEFAULT_LANG;
  const prefs = await getPrefs(telegramId);
  return isLang(prefs.lang) ? prefs.lang : DEFAULT_LANG;
}

/**
 * Users who enabled a given notification.
 */
export async function getUsersWithNotify(kind: 'magnetic' | 'solar'): Promise<{ telegramId: number; prefs: UserPrefs }[]> {
  const snapshot = await prefsCollection.where(`notify.${kind}`, '==', true).get();
  return snapshot.docs.map((doc) => {
    const prefs = doc.data() as UserPrefs;
    const telegramId = Number(doc.id);
    cache.set(telegramId, prefs);
    return { telegramId, prefs };
  });
}

/** All stored preferences (for admin statistics). */
export async function getAllPrefs(): Promise<UserPrefs[]> {
  const snapshot = await prefsCollection.get();
  return snapshot.docs.map((doc) => doc.data() as UserPrefs);
}
