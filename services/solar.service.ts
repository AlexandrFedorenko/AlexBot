import axios from 'axios';
import { config } from '../config/env';
import { SolarStation } from './prefs.service';
import { Lang } from '../utils/i18n';

/**
 * Solar forecast for a PV station using Open-Meteo (free, no key).
 * Production estimate = tilted irradiance × kWp × performance ratio.
 */
const PERFORMANCE_RATIO = 0.8;

export interface SolarDay {
  date: string; // YYYY-MM-DD
  sunrise: string; // HH:MM
  sunset: string; // HH:MM
  sunHours: number;
  daytimeClouds: number; // %
  kwh: number;
  /** Ranges like "10:00–14:00" with the best production */
  bestHours: string;
  /** kWh per installed kWp, used for the day rating */
  specificYield: number;
}

interface ForecastResponse {
  hourly: { time: string[]; global_tilted_irradiance: (number | null)[]; cloud_cover: (number | null)[] };
  daily: { time: string[]; sunrise: string[]; sunset: string[]; sunshine_duration: (number | null)[] };
}

async function fetchForecast(station: SolarStation, azimuth: number, days: number): Promise<ForecastResponse> {
  const { data } = await axios.get<ForecastResponse>('https://api.open-meteo.com/v1/forecast', {
    params: {
      latitude: station.lat,
      longitude: station.lon,
      hourly: 'global_tilted_irradiance,cloud_cover',
      daily: 'sunrise,sunset,sunshine_duration',
      tilt: station.tilt,
      azimuth,
      timezone: config.timezone,
      forecast_days: days,
    },
    timeout: 15000,
  });
  return data;
}

function hhmm(isoLocal: string): string {
  return isoLocal.slice(11, 16);
}

function rangesFromHours(hours: number[]): string {
  if (hours.length === 0) return '—';
  const ranges: string[] = [];
  let start = hours[0];
  let prev = hours[0];
  for (let i = 1; i <= hours.length; i++) {
    if (i < hours.length && hours[i] === prev + 1) {
      prev = hours[i];
      continue;
    }
    // Open-Meteo values describe the preceding hour, so hour H covers (H-1)..H
    ranges.push(`${String(start - 1).padStart(2, '0')}:00–${String(prev).padStart(2, '0')}:00`);
    start = hours[i];
    prev = hours[i];
  }
  return ranges.join(', ');
}

export async function getSolarForecast(station: SolarStation, days = 2): Promise<SolarDay[]> {
  // East-west systems: half of the panels face each side
  const responses =
    station.azimuth === 'ew'
      ? await Promise.all([fetchForecast(station, -90, days), fetchForecast(station, 90, days)])
      : [await fetchForecast(station, station.azimuth, days)];

  const base = responses[0];
  const gti = base.hourly.time.map(
    (_, i) => responses.reduce((sum, r) => sum + (r.hourly.global_tilted_irradiance[i] ?? 0), 0) / responses.length
  );

  return base.daily.time.map((date, d) => {
    const sunrise = base.daily.sunrise[d];
    const sunset = base.daily.sunset[d];
    const indexes = base.hourly.time.map((time, i) => ({ time, i })).filter(({ time }) => time.startsWith(date));

    const production = indexes.map(({ time, i }) => ({
      hour: Number(time.slice(11, 13)),
      wh: (gti[i] / 1000) * station.kwp * PERFORMANCE_RATIO * 1000,
    }));
    const kwh = production.reduce((sum, p) => sum + p.wh, 0) / 1000;

    const daytime = indexes.filter(({ time }) => time >= sunrise && time <= sunset);
    const clouds = daytime.length
      ? daytime.reduce((sum, { i }) => sum + (base.hourly.cloud_cover[i] ?? 0), 0) / daytime.length
      : 0;

    const peak = Math.max(0, ...production.map((p) => p.wh));
    const best = peak > 0 ? production.filter((p) => p.wh >= peak * 0.7).map((p) => p.hour) : [];

    return {
      date,
      sunrise: hhmm(sunrise),
      sunset: hhmm(sunset),
      sunHours: Math.round(((base.daily.sunshine_duration[d] ?? 0) / 3600) * 10) / 10,
      daytimeClouds: Math.round(clouds),
      kwh: Math.round(kwh * 10) / 10,
      bestHours: rangesFromHours(best),
      specificYield: station.kwp > 0 ? kwh / station.kwp : 0,
    };
  });
}

export function ratingKey(specificYield: number): string {
  if (specificYield >= 4) return 'solar.rating_excellent';
  if (specificYield >= 2.5) return 'solar.rating_good';
  if (specificYield >= 1) return 'solar.rating_medium';
  return 'solar.rating_poor';
}

export async function geocodeCity(
  name: string,
  lang: Lang
): Promise<{ lat: number; lon: number; place: string; timezone?: string } | null> {
  const { data } = await axios.get<{
    results?: { latitude: number; longitude: number; name: string; admin1?: string; timezone?: string }[];
  }>(
    'https://geocoding-api.open-meteo.com/v1/search',
    { params: { name, count: 1, language: lang, format: 'json' }, timeout: 10000 }
  );
  const result = data.results?.[0];
  if (!result) return null;
  return {
    lat: result.latitude,
    lon: result.longitude,
    place: result.admin1 ? `${result.name}, ${result.admin1}` : result.name,
    timezone: result.timezone,
  };
}
