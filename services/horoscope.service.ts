import axios from 'axios';
import { config } from '../config/env';
import { HoroscopeResponse, ZodiacSign } from '../types';

/**
 * Daily horoscope text for a sign.
 *
 * Primary source: the free ignio.com XML export (Russian, no key, one request for all signs,
 * cached for an hour). Fallback: the RapidAPI horoscope, only when its key is configured.
 */

const IGNIO_URL = 'https://ignio.com/r/export/utf/xml/daily/com.xml';
const CACHE_MS = 60 * 60 * 1000;

export interface HoroscopeText {
  text: string;
  /** Language of the source text */
  lang: 'ru' | 'en';
}

let cache: { at: number; xml: string } | null = null;

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&');
}

/** Extracts <sign><today>…</today></sign> from the ignio XML. */
export function parseIgnio(xml: string, sign: ZodiacSign): string | null {
  const block = xml.match(new RegExp(`<${sign}>([\\s\\S]*?)</${sign}>`));
  const today = block?.[1].match(/<today>([\s\S]*?)<\/today>/);
  const text = today ? decodeEntities(today[1].replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/\s+/g, ' ').trim() : '';
  return text || null;
}

async function fromIgnio(sign: ZodiacSign): Promise<string | null> {
  if (!cache || Date.now() - cache.at > CACHE_MS) {
    const { data } = await axios.get<string>(IGNIO_URL, { timeout: 15000, responseType: 'text' });
    cache = { at: Date.now(), xml: data };
  }
  return parseIgnio(cache.xml, sign);
}

async function fromRapidApi(sign: ZodiacSign): Promise<string | null> {
  const { url, key, host } = config.apis.horoscope;
  if (!url || !key) return null;
  const { data } = await axios.get<HoroscopeResponse>(url, {
    params: { sign, day: 'today' },
    headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': host },
    timeout: 15000,
  });
  return data?.data?.horoscope_data || null;
}

export async function getHoroscope(sign: ZodiacSign): Promise<HoroscopeText | null> {
  try {
    const text = await fromIgnio(sign);
    if (text) return { text, lang: 'ru' };
  } catch (error) {
    console.error('Horoscope (ignio) failed:', error instanceof Error ? error.message : error);
  }
  try {
    const text = await fromRapidApi(sign);
    if (text) return { text, lang: 'en' };
  } catch (error) {
    console.error('Horoscope (RapidAPI) failed:', error instanceof Error ? error.message : error);
  }
  return null;
}
