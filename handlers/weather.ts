import axios from 'axios';
import { Markup } from 'telegraf';
import { BotContext, WeatherResponse, WeatherForecastResponse } from '../types';
import { config } from '../config/env';
import { CITIES } from '../config/cities';
import { Lang, t, dateLocale, allLangs } from '../utils/i18n';

/** Map a pressed city button (in any language) to the OpenWeather query. */
export function cityQueryFromButton(text: string): string | undefined {
  const city = CITIES.find((c) => allLangs(`cities.${c.id}`).includes(text));
  return city?.query;
}

export function allCityButtons(): string[] {
  return CITIES.flatMap((c) => allLangs(`cities.${c.id}`));
}

export async function showCityMenu(ctx: BotContext, lang: Lang): Promise<void> {
  const names = CITIES.map((c) => t(lang, `cities.${c.id}`));
  const rows: string[][] = [];
  for (let i = 0; i < names.length; i += 2) rows.push(names.slice(i, i + 2));
  rows.push([t(lang, 'buttons.manual_city'), t(lang, 'buttons.main_menu')]);

  await ctx.reply(t(lang, 'weather.choose_city'), Markup.keyboard(rows).resize());
}

function owmLang(lang: Lang): string {
  return lang === 'uk' ? 'uk' : 'ru';
}

/**
 * Current weather for a city.
 */
export async function sendCurrentWeather(ctx: BotContext, lang: Lang, cityQuery: string): Promise<void> {
  const query = cityQuery.trim();
  if (!query) {
    await ctx.reply(t(lang, 'weather.enter_city'));
    return;
  }

  try {
    const { data } = await axios.get<WeatherResponse>('https://api.openweathermap.org/data/2.5/weather', {
      params: { q: query, appid: config.apis.weather.key, units: 'metric', lang: owmLang(lang) },
      timeout: 10000,
    });

    await ctx.reply(
      t(lang, 'weather.result', {
        city: data.name,
        temp: Math.round(data.main.temp),
        feels_like: Math.round(data.main.feels_like),
        description: data.weather[0]?.description || 'N/A',
      })
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ Error when retrieving weather:', message);
    await ctx.reply(t(lang, 'weather.not_found'));
  }
}

/**
 * 3-day forecast for a city (one entry per 24 hours).
 */
export async function sendForecast(ctx: BotContext, lang: Lang, cityQuery: string): Promise<void> {
  const query = cityQuery.trim();
  if (!query) {
    await ctx.reply(t(lang, 'weather.enter_city'));
    return;
  }

  try {
    const { data } = await axios.get<WeatherForecastResponse>('https://api.openweathermap.org/data/2.5/forecast', {
      params: { q: query, appid: config.apis.weather.key, units: 'metric', lang: owmLang(lang), cnt: 24 },
      timeout: 10000,
    });

    const parts = [t(lang, 'weather.forecast_title', { city: data.city.name })];
    // Every 8th entry = 24 hours (entries are 3 hours apart)
    for (let i = 0; i < data.list.length; i += 8) {
      const day = data.list[i];
      parts.push(
        t(lang, 'weather.forecast_day', {
          date: new Date(day.dt * 1000).toLocaleDateString(dateLocale(lang), { timeZone: config.timezone }),
          temp: Math.round(day.main.temp),
          feels_like: Math.round(day.main.feels_like),
          description: day.weather[0]?.description || 'N/A',
        })
      );
    }

    await ctx.reply(parts.join('\n\n'));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('❌ Error when receiving weather forecast:', message);
    await ctx.reply(t(lang, 'weather.not_found'));
  }
}
