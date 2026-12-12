import { Markup, Telegraf } from 'telegraf';
import { BotContext } from '../types';
import { getLang, getPrefs, updatePrefs, SolarStation } from '../services/prefs.service';
import { geocodeCity, getSolarForecast, ratingKey, SolarDay } from '../services/solar.service';
import { stateManager } from '../utils/state.manager';
import { mainMenuKeyboard } from '../utils/menu.utils';
import { allLangs, dateLocale, Lang, t } from '../utils/i18n';

/** Station being configured, per user, until all steps are chosen. */
const drafts = new Map<number, Partial<SolarStation>>();

const KWP_OPTIONS = [1, 2, 3, 5, 7, 10, 12, 15, 20, 30];
const TILT_OPTIONS = [10, 20, 30, 35, 45, 60, 90];
const AZIMUTH_OPTIONS: { value: number | 'ew'; key: string }[] = [
  { value: 0, key: 'az_south' },
  { value: -45, key: 'az_southeast' },
  { value: 45, key: 'az_southwest' },
  { value: -90, key: 'az_east' },
  { value: 90, key: 'az_west' },
  { value: 'ew', key: 'az_eastwest' },
];

function azimuthLabel(lang: Lang, azimuth: number | 'ew'): string {
  const option = AZIMUTH_OPTIONS.find((o) => o.value === azimuth);
  return option ? t(lang, `solar.${option.key}`) : `${azimuth}°`;
}

function formatDate(lang: Lang, isoDay: string): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(dateLocale(lang), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

export function formatSolarDay(lang: Lang, day: SolarDay): string {
  return [
    `${t(lang, 'solar.day_title', { date: formatDate(lang, day.date) })} · ${t(lang, ratingKey(day.specificYield))}`,
    t(lang, 'solar.day_body', {
      sunrise: day.sunrise,
      sunset: day.sunset,
      sun_hours: day.sunHours,
      clouds: day.daytimeClouds,
      kwh: day.kwh,
      best: day.bestHours,
    }),
  ].join('\n');
}

function stationHeader(lang: Lang, station: SolarStation): string {
  return t(lang, 'solar.title', {
    place: station.place,
    kwp: station.kwp,
    tilt: station.tilt,
    azimuth: azimuthLabel(lang, station.azimuth),
  });
}

async function forecastKeyboard(userId: number, lang: Lang) {
  const prefs = await getPrefs(userId);
  const enabled = !!prefs.notify?.solar;
  return Markup.inlineKeyboard([
    [Markup.button.callback(t(lang, enabled ? 'solar.notify_on' : 'solar.notify_off'), 'sl:notify')],
    [Markup.button.callback(t(lang, 'solar.settings'), 'sl:setup')],
  ]);
}

async function showForecast(ctx: BotContext, lang: Lang, station: SolarStation): Promise<void> {
  await ctx.reply(t(lang, 'solar.loading'));
  try {
    const days = await getSolarForecast(station, 2);
    const text = [stationHeader(lang, station), '', ...days.map((d) => formatSolarDay(lang, d) + '\n'), t(lang, 'solar.note')].join(
      '\n'
    );
    await ctx.reply(text, await forecastKeyboard(ctx.from!.id, lang));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('Solar forecast error:', message);
    await ctx.reply(t(lang, 'solar.error'));
  }
}

async function startSetup(ctx: BotContext, lang: Lang): Promise<void> {
  const userId = ctx.from!.id;
  drafts.set(userId, {});
  stateManager.updateUserState(userId, { awaiting: 'solar_city' });
  await ctx.reply(
    t(lang, 'solar.setup_intro'),
    Markup.keyboard([[Markup.button.locationRequest(t(lang, 'buttons.send_location'))], [t(lang, 'buttons.cancel')]]).resize()
  );
}

function gridKeyboard(options: { label: string; data: string }[], perRow: number) {
  const rows = [];
  for (let i = 0; i < options.length; i += perRow) {
    rows.push(options.slice(i, i + perRow).map((o) => Markup.button.callback(o.label, o.data)));
  }
  return Markup.inlineKeyboard(rows);
}

async function askKwp(ctx: BotContext, lang: Lang, place: string): Promise<void> {
  await ctx.reply(`📍 ${place}`, mainMenuKeyboard(ctx.from!.id, lang));
  await ctx.reply(
    t(lang, 'solar.choose_kwp'),
    gridKeyboard(KWP_OPTIONS.map((v) => ({ label: `${v} кВт`, data: `sl:k:${v}` })), 5)
  );
}

/** Location chosen (geolocation or city name). */
async function setLocation(ctx: BotContext, lang: Lang, lat: number, lon: number, place: string): Promise<void> {
  const userId = ctx.from!.id;
  drafts.set(userId, { ...(drafts.get(userId) || {}), lat, lon, place });
  stateManager.updateUserState(userId, { awaiting: undefined });
  await askKwp(ctx, lang, place);
}

/**
 * Handle typed city name during setup. Returns true if consumed.
 */
export async function handleSolarText(ctx: BotContext, text: string): Promise<boolean> {
  const userId = ctx.from!.id;
  if (stateManager.getUserState(userId).awaiting !== 'solar_city') return false;
  const lang = await getLang(userId);

  try {
    const found = await geocodeCity(text.trim(), lang);
    if (!found) {
      await ctx.reply(t(lang, 'solar.city_not_found'));
      return true;
    }
    await setLocation(ctx, lang, found.lat, found.lon, found.place);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('Geocoding error:', message);
    await ctx.reply(t(lang, 'solar.error'));
  }
  return true;
}

export function cancelSolarSetup(userId: number): void {
  drafts.delete(userId);
}

export async function showSolar(ctx: BotContext, lang: Lang): Promise<void> {
  const prefs = await getPrefs(ctx.from!.id);
  if (prefs.solar) {
    await showForecast(ctx, lang, prefs.solar);
  } else {
    await startSetup(ctx, lang);
  }
}

export function registerSolarHandlers(bot: Telegraf): void {
  bot.hears(allLangs('buttons.solar'), async (ctx) => {
    await showSolar(ctx, await getLang(ctx.from.id));
  });

  bot.on('location', async (ctx, next) => {
    const userId = ctx.from.id;
    if (stateManager.getUserState(userId).awaiting !== 'solar_city') return next();
    const lang = await getLang(userId);
    const { latitude, longitude } = ctx.message.location;
    await setLocation(ctx, lang, latitude, longitude, `${latitude.toFixed(3)}, ${longitude.toFixed(3)}`);
  });

  bot.action('sl:setup', async (ctx) => {
    await ctx.answerCbQuery();
    await startSetup(ctx, await getLang(ctx.from!.id));
  });

  bot.action(/^sl:k:(\d+(?:\.\d+)?)$/, async (ctx) => {
    const userId = ctx.from!.id;
    const lang = await getLang(userId);
    drafts.set(userId, { ...(drafts.get(userId) || {}), kwp: Number(ctx.match[1]) });
    await ctx.answerCbQuery();
    await ctx
      .editMessageText(
        t(lang, 'solar.choose_tilt'),
        gridKeyboard(TILT_OPTIONS.map((v) => ({ label: `${v}°`, data: `sl:t:${v}` })), 4)
      )
      .catch(() => undefined);
  });

  bot.action(/^sl:t:(\d+)$/, async (ctx) => {
    const userId = ctx.from!.id;
    const lang = await getLang(userId);
    drafts.set(userId, { ...(drafts.get(userId) || {}), tilt: Number(ctx.match[1]) });
    await ctx.answerCbQuery();
    await ctx
      .editMessageText(
        t(lang, 'solar.choose_azimuth'),
        gridKeyboard(AZIMUTH_OPTIONS.map((o) => ({ label: t(lang, `solar.${o.key}`), data: `sl:a:${o.value}` })), 2)
      )
      .catch(() => undefined);
  });

  bot.action(/^sl:a:(-?\d+|ew)$/, async (ctx) => {
    const userId = ctx.from!.id;
    const lang = await getLang(userId);
    const raw = ctx.match[1];
    const draft = { ...(drafts.get(userId) || {}), azimuth: raw === 'ew' ? 'ew' : Number(raw) } as Partial<SolarStation>;
    await ctx.answerCbQuery();

    if (draft.lat === undefined || draft.lon === undefined || !draft.kwp || draft.tilt === undefined) {
      // Draft lost (e.g. bot restarted) — start over
      await startSetup(ctx, lang);
      return;
    }

    const station = draft as SolarStation;
    drafts.delete(userId);
    await updatePrefs(userId, { solar: station });
    await ctx.editMessageText(t(lang, 'solar.saved')).catch(() => undefined);
    await showForecast(ctx, lang, station);
  });

  bot.action('sl:notify', async (ctx) => {
    const userId = ctx.from!.id;
    const lang = await getLang(userId);
    const prefs = await getPrefs(userId);
    const enabled = !prefs.notify?.solar;
    await updatePrefs(userId, { notify: { solar: enabled } });
    await ctx.answerCbQuery(t(lang, enabled ? 'solar.notify_enabled' : 'solar.notify_disabled'));
    await ctx.editMessageReplyMarkup((await forecastKeyboard(userId, lang)).reply_markup).catch(() => undefined);
  });
}

/**
 * Evening job: tomorrow's solar forecast for subscribers with a configured station.
 */
export async function sendSolarEvening(
  bot: Telegraf,
  users: { telegramId: number; lang: Lang; station?: SolarStation }[]
): Promise<void> {
  for (const user of users) {
    if (!user.station) continue;
    try {
      const days = await getSolarForecast(user.station, 2);
      const tomorrow = days[1];
      if (!tomorrow) continue;
      await bot.telegram.sendMessage(
        user.telegramId,
        [t(user.lang, 'solar.evening_title'), stationHeader(user.lang, user.station), '', formatSolarDay(user.lang, tomorrow)].join(
          '\n'
        )
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error(`[Solar] Failed to notify ${user.telegramId}:`, message);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
