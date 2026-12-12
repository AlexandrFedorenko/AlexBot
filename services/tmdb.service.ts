import axios from 'axios';
import { config } from '../config/env';
import { Lang } from '../utils/i18n';

/**
 * Movie suggestions from TMDB (free API key).
 * Accepts either a v3 API key or a v4 read access token.
 */
export const MOVIE_GENRES: Record<string, number> = {
  comedy: 35,
  action: 28,
  drama: 18,
  thriller: 53,
  horror: 27,
  scifi: 878,
  animation: 16,
  family: 10751,
};

export interface Suggestion {
  id: number;
  title: string;
  year: string;
  rating: string;
  overview: string;
  posterUrl?: string;
}

interface TmdbItem {
  id: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  overview?: string;
  poster_path?: string | null;
}

export function isTmdbConfigured(): boolean {
  return !!config.apis.tmdb.key;
}

function client() {
  const key = config.apis.tmdb.key;
  const isBearer = key.startsWith('eyJ');
  return axios.create({
    baseURL: 'https://api.themoviedb.org/3',
    timeout: 15000,
    headers: isBearer ? { Authorization: `Bearer ${key}` } : undefined,
    params: isBearer ? undefined : { api_key: key },
  });
}

function tmdbLang(lang: Lang): string {
  return lang === 'uk' ? 'uk-UA' : 'ru-RU';
}

const recent = new Map<number, number[]>();

function pickFresh(userId: number, items: TmdbItem[]): TmdbItem | undefined {
  const seen = recent.get(userId) || [];
  const candidates = items.filter((i) => i.poster_path && !seen.includes(i.id));
  const pool = candidates.length ? candidates : items;
  const item = pool[Math.floor(Math.random() * pool.length)];
  if (item) recent.set(userId, [...seen, item.id].slice(-50));
  return item;
}

/**
 * category: a key of MOVIE_GENRES, or "trending_movies" / "trending_tv"
 */
export async function suggest(userId: number, category: string, lang: Lang): Promise<Suggestion | null> {
  const api = client();
  const language = tmdbLang(lang);
  let items: TmdbItem[];

  if (category === 'trending_movies' || category === 'trending_tv') {
    const type = category === 'trending_tv' ? 'tv' : 'movie';
    const page = 1 + Math.floor(Math.random() * 3);
    const { data } = await api.get<{ results: TmdbItem[] }>(`/trending/${type}/week`, { params: { language, page } });
    items = data.results;
  } else {
    const genre = MOVIE_GENRES[category];
    if (!genre) return null;
    const page = 1 + Math.floor(Math.random() * 15);
    const { data } = await api.get<{ results: TmdbItem[] }>('/discover/movie', {
      params: {
        language,
        with_genres: genre,
        sort_by: 'popularity.desc',
        'vote_count.gte': 300,
        'vote_average.gte': 6.5,
        include_adult: false,
        page,
      },
    });
    items = data.results;
  }

  const item = pickFresh(userId, items);
  if (!item) return null;

  return {
    id: item.id,
    title: item.title || item.name || '—',
    year: (item.release_date || item.first_air_date || '').slice(0, 4) || '—',
    rating: (item.vote_average ?? 0).toFixed(1),
    overview: item.overview || '',
    posterUrl: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : undefined,
  };
}
