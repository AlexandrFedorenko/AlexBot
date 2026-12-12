import axios from 'axios';
import { db } from './firebase.service';
import { config } from '../config/env';

/**
 * Parcel tracking.
 *  - Nova Poshta: official API (free key), 14-digit waybill numbers
 *  - Everything else (Ukrposhta, Meest, AliExpress, Temu, ...): 17TRACK API
 *    (free plan: 100 new registrations per month, carrier auto-detected)
 */
export type Carrier = 'np' | '17track';

export type ParcelStatus =
  | 'NotFound'
  | 'InfoReceived'
  | 'InTransit'
  | 'Expired'
  | 'AvailableForPickup'
  | 'OutForDelivery'
  | 'DeliveryFailure'
  | 'Delivered'
  | 'Exception';

export interface Parcel {
  id: string;
  userId: number;
  number: string;
  carrier: Carrier;
  status?: ParcelStatus;
  /** Carrier's own description of the latest event */
  details?: string;
  delivered: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface TrackResult {
  number: string;
  status: ParcelStatus;
  details: string;
}

export class QuotaExceededError extends Error {}

export const MAX_PARCELS_PER_USER = 20;
const parcelsCollection = db.collection('parcels');

/* ---------- Detection ---------- */

export function normalizeNumber(text: string): string {
  return text.replace(/[\s-]/g, '').toUpperCase();
}

export function isValidNumber(number: string): boolean {
  return /^[A-Z0-9]{8,40}$/.test(number);
}

export function detectCarrier(number: string): Carrier {
  // Nova Poshta waybills: 14 digits starting with 5 or 2 (e.g. 59..., 20...).
  // Without a Nova Poshta key they are tracked through 17TRACK as well.
  const isNovaPoshta = /^[25]\d{13}$/.test(number);
  return isNovaPoshta && config.apis.novaPoshta.key ? 'np' : '17track';
}

export function isCarrierConfigured(carrier: Carrier): boolean {
  return carrier === 'np' ? !!config.apis.novaPoshta.key : !!config.apis.track17.key;
}

/* ---------- Nova Poshta ---------- */

interface NpStatusDocument {
  Number: string;
  StatusCode: string;
  Status: string;
  WarehouseRecipient?: string;
  CityRecipient?: string;
  ScheduledDeliveryDate?: string;
}

function npStatus(code: number): ParcelStatus {
  if (code === 1) return 'InfoReceived';
  if (code === 2) return 'Exception';
  if (code === 3) return 'NotFound';
  if ([7, 8].includes(code)) return 'AvailableForPickup';
  if ([9, 10, 11].includes(code)) return 'Delivered';
  if (code === 101) return 'OutForDelivery';
  if ([102, 103, 108, 111].includes(code)) return 'DeliveryFailure';
  return 'InTransit';
}

async function trackNovaPoshta(numbers: string[]): Promise<TrackResult[]> {
  const results: TrackResult[] = [];
  // API accepts up to 100 documents per request
  for (let i = 0; i < numbers.length; i += 100) {
    const chunk = numbers.slice(i, i + 100);
    const { data } = await axios.post<{ success: boolean; data: NpStatusDocument[]; errors: string[] }>(
      'https://api.novaposhta.ua/v2.0/json/',
      {
        apiKey: config.apis.novaPoshta.key,
        modelName: 'TrackingDocument',
        calledMethod: 'getStatusDocuments',
        methodProperties: { Documents: chunk.map((n) => ({ DocumentNumber: n })) },
      },
      { timeout: 15000 }
    );
    if (!data.success) throw new Error(`Nova Poshta: ${data.errors?.join(', ') || 'request failed'}`);

    for (const doc of data.data) {
      const details = [doc.Status, doc.WarehouseRecipient || doc.CityRecipient].filter(Boolean).join(' · ');
      results.push({ number: doc.Number, status: npStatus(Number(doc.StatusCode)), details });
    }
  }
  return results;
}

/* ---------- 17TRACK ---------- */

const TRACK17_BASE = 'https://api.17track.net/track/v2.4';

function track17() {
  return axios.create({
    baseURL: TRACK17_BASE,
    timeout: 20000,
    headers: { '17token': config.apis.track17.key, 'Content-Type': 'application/json' },
  });
}

interface Track17Rejected {
  number: string;
  error?: { code: number; message: string };
}

async function registerTrack17(number: string): Promise<void> {
  const { data } = await track17().post<{ data: { accepted: unknown[]; rejected: Track17Rejected[] } }>('/register', [
    { number },
  ]);
  const rejected = data.data?.rejected?.[0];
  if (!rejected) return;

  const message = rejected.error?.message || '';
  if (/already/i.test(message)) return; // registered earlier — fine
  if (/quota/i.test(message)) throw new QuotaExceededError(message);
  throw new Error(`17TRACK: ${message || 'registration rejected'}`);
}

interface Track17Info {
  number: string;
  track_info?: {
    latest_status?: { status?: string };
    latest_event?: { description?: string; location?: string; time_iso?: string };
  };
}

const KNOWN_STATUSES: ParcelStatus[] = [
  'NotFound',
  'InfoReceived',
  'InTransit',
  'Expired',
  'AvailableForPickup',
  'OutForDelivery',
  'DeliveryFailure',
  'Delivered',
  'Exception',
];

async function trackTrack17(numbers: string[]): Promise<TrackResult[]> {
  const results: TrackResult[] = [];
  // Up to 40 numbers per request
  for (let i = 0; i < numbers.length; i += 40) {
    const chunk = numbers.slice(i, i + 40);
    const { data } = await track17().post<{ data: { accepted: Track17Info[] } }>(
      '/gettrackinfo',
      chunk.map((number) => ({ number }))
    );
    for (const item of data.data?.accepted || []) {
      const raw = item.track_info?.latest_status?.status as ParcelStatus | undefined;
      const status = raw && KNOWN_STATUSES.includes(raw) ? raw : 'NotFound';
      const event = item.track_info?.latest_event;
      const details = [event?.description, event?.location].filter(Boolean).join(' · ');
      results.push({ number: item.number, status, details });
    }
    // Respect the 3 requests/second limit
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return results;
}

export async function trackNumbers(carrier: Carrier, numbers: string[]): Promise<TrackResult[]> {
  if (numbers.length === 0 || !isCarrierConfigured(carrier)) return [];
  return carrier === 'np' ? trackNovaPoshta(numbers) : trackTrack17(numbers);
}

/* ---------- Storage ---------- */

function docId(userId: number, number: string): string {
  return `${userId}_${number}`;
}

export async function getUserParcels(userId: number): Promise<Parcel[]> {
  const snapshot = await parcelsCollection.where('userId', '==', userId).get();
  return snapshot.docs
    .map((doc) => ({ id: doc.id, ...(doc.data() as Omit<Parcel, 'id'>) }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getActiveParcels(): Promise<Parcel[]> {
  const snapshot = await parcelsCollection.where('delivered', '==', false).get();
  return snapshot.docs.map((doc) => ({ id: doc.id, ...(doc.data() as Omit<Parcel, 'id'>) }));
}

/**
 * Add a parcel for a user. Throws QuotaExceededError when the 17TRACK quota is used up.
 */
export async function addParcel(userId: number, number: string): Promise<Parcel> {
  const carrier = detectCarrier(number);
  if (carrier === '17track') await registerTrack17(number);

  const parcel: Parcel = {
    id: docId(userId, number),
    userId,
    number,
    carrier,
    delivered: false,
    createdAt: new Date().toISOString(),
  };

  // Best-effort first status
  try {
    const [result] = await trackNumbers(carrier, [number]);
    if (result) {
      parcel.status = result.status;
      parcel.details = result.details;
      parcel.delivered = result.status === 'Delivered';
      parcel.updatedAt = new Date().toISOString();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.warn(`[Parcels] First status for ${number} failed:`, message);
  }

  const { id, ...data } = parcel;
  await parcelsCollection.doc(id).set(data);
  return parcel;
}

export async function deleteParcel(userId: number, id: string): Promise<void> {
  const doc = await parcelsCollection.doc(id).get();
  if (doc.exists && Number(doc.data()?.userId) === userId) {
    await parcelsCollection.doc(id).delete();
  }
}

export async function saveStatus(parcel: Parcel, result: TrackResult): Promise<void> {
  await parcelsCollection.doc(parcel.id).set(
    {
      status: result.status,
      details: result.details,
      delivered: result.status === 'Delivered',
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

/**
 * Fetch current statuses and return parcels whose status or details changed.
 */
export async function refreshParcels(parcels: Parcel[]): Promise<{ parcel: Parcel; result: TrackResult }[]> {
  const changed: { parcel: Parcel; result: TrackResult }[] = [];

  for (const carrier of ['np', '17track'] as Carrier[]) {
    const group = parcels.filter((p) => p.carrier === carrier);
    if (group.length === 0) continue;

    let results: TrackResult[] = [];
    try {
      results = await trackNumbers(carrier, [...new Set(group.map((p) => p.number))]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error(`[Parcels] Tracking via ${carrier} failed:`, message);
      continue;
    }

    for (const parcel of group) {
      const result = results.find((r) => normalizeNumber(r.number) === parcel.number);
      if (!result) continue;
      if (result.status !== parcel.status || result.details !== parcel.details) {
        await saveStatus(parcel, result);
        changed.push({ parcel, result });
      }
    }
  }

  return changed;
}
