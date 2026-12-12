import { Markup, Telegraf } from 'telegraf';
import { BotContext } from '../types';
import { config } from '../config/env';
import { getKpForecast, groupByDay, kpLevelKey, KpDay } from '../services/geomagnetic.service';
import { getLang, getPrefs, updatePrefs } from '../services/prefs.service';
import { allLangs, dateLocale, Lang, t } from '../utils/i18n';

function formatDate(lang: Lang, isoDay: string): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  // Noon UTC avoids timezone shifts when formatting a calendar date
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString(dateLocale(lang), {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

function compressHours(hours: string[]): string {
  // "03:00, 06:00, 09:00" → 3-hour blocks "03:00–12:00"
  const starts = hours.map((h) => Number(h.slice(0, 2)));
  const ranges: string[] = [];
  let start = starts[0];
  let prev = starts[0];
  for (let i = 1; i <= starts.length; i++) {
    if (i < starts.length && starts[i] === prev + 3) {
      prev = starts[i];
      continue;
    }
    const end = (prev + 3) % 24;
    ranges.push(`${String(start).padStart(2, '0')}:00–${String(end).padStart(2, '0')}:00`);
    start = starts[i];
    prev = starts[i];
  }
  return ranges.join(', ');
}

export function formatDays(lang: Lang, days: KpDay[]): string {
  return days
    .map((day) => {
      const line = t(lang, 'magnetic.day', {
        date: formatDate(lang, day.date),
        level: t(lang, kpLevelKey(day.maxKp)),
        kp: day.maxKp.toFixed(1),
      });
      return day.stormHours.length
        ? `${line}\n${t(lang, 'magnetic.storm_hours', { hours: compressHours(day.stormHours) })}`
        : line;
    })
    .join('\n');
}

async function notifyKeyboard(userId: number, lang: Lang) {
  const prefs = await getPrefs(userId);
  const enabled = !!prefs.notify?.magnetic;
  return Markup.inlineKeyboard([
    [Markup.button.callback(t(lang, enabled ? 'magnetic.notify_on' : 'magnetic.notify_off'), 'mg:notify')],
  ]);
}

export async function showMagnetic(ctx: BotContext, lang: Lang): Promise<void> {
  const userId = ctx.from!.id;
  await ctx.reply(t(lang, 'magnetic.loading'));
  try {
    const days = groupByDay(await getKpForecast());
    const text = [
      t(lang, 'magnetic.title'),
      '',
      formatDays(lang, days),
      '',
      t(lang, 'magnetic.legend'),
      t(lang, 'magnetic.source'),
    ].join('\n');
    await ctx.reply(text, await notifyKeyboard(userId, lang));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('Magnetic forecast error:', message);
    await ctx.reply(t(lang, 'magnetic.error'));
  }
}

export function registerMagneticHandlers(bot: Telegraf): void {
  bot.hears(allLangs('buttons.magnetic'), async (ctx) => {
    await showMagnetic(ctx, await getLang(ctx.from.id));
  });

  bot.action('mg:notify', async (ctx) => {
    const userId = ctx.from!.id;
    const lang = await getLang(userId);
    const prefs = await getPrefs(userId);
    const enabled = !prefs.notify?.magnetic;
    await updatePrefs(userId, { notify: { magnetic: enabled } });
    await ctx.answerCbQuery(t(lang, enabled ? 'magnetic.notify_enabled' : 'magnetic.notify_disabled'));
    await ctx.editMessageReplyMarkup((await notifyKeyboard(userId, lang)).reply_markup).catch(() => undefined);
  });
}

/**
 * Morning job: warn subscribers if a storm (Kp >= 5) is expected today or tomorrow.
 */
export async function sendMagneticAlerts(bot: Telegraf, users: { telegramId: number; lang: Lang }[]): Promise<void> {
  if (users.length === 0) return;
  const days = groupByDay(await getKpForecast()).slice(0, 2);
  const stormDays = days.filter((d) => d.maxKp >= 5);
  if (stormDays.length === 0) {
    console.log('[Magnetic] No storms expected today/tomorrow');
    return;
  }

  for (const user of users) {
    try {
      await bot.telegram.sendMessage(
        user.telegramId,
        t(user.lang, 'magnetic.alert', { days: formatDays(user.lang, stormDays) })
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error(`[Magnetic] Failed to notify ${user.telegramId}:`, message);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  console.log(`[Magnetic] Alerts sent to ${users.length} users (tz ${config.timezone})`);
}
