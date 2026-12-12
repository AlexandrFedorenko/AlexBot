import { MiddlewareFn, Telegraf, Context } from 'telegraf';
import { config } from '../config/env';
import { loadUsers } from '../services/users.service';
import { getAllPrefs, getLang } from '../services/prefs.service';
import { getUsageStats, trackActivity } from '../services/stats.service';
import { allLangs, Lang, t } from '../utils/i18n';

/** Main menu features counted in the statistics. */
const TRACKED = [
  'weather',
  'weather_3days',
  'solar',
  'magnetic',
  'rates',
  'movies',
  'horoscope',
  'numerology',
  'human_design',
  'cocktail',
  'new_year',
  'language',
];

/**
 * Records who used the bot today and which menu feature was opened. Never blocks the update.
 */
export function statsMiddleware(): MiddlewareFn<Context> {
  const byText = new Map<string, string>();
  for (const key of TRACKED) for (const text of allLangs(`buttons.${key}`)) byText.set(text, key);

  return (ctx, next) => {
    const userId = ctx.from?.id;
    if (userId) {
      const text = ctx.message && 'text' in ctx.message ? ctx.message.text : undefined;
      const feature = text === '/start' ? 'start' : text ? byText.get(text) : undefined;
      trackActivity(userId, feature);
    }
    return next();
  };
}

function formatDate(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(lang === 'uk' ? 'uk-UA' : 'ru-RU', { timeZone: config.timezone });
}

async function buildReport(lang: Lang): Promise<string> {
  const k = (key: string, params?: Record<string, string | number>) => t(lang, `stats.${key}`, params);
  const [users, prefs, usage] = await Promise.all([loadUsers(), getAllPrefs(), getUsageStats()]);

  const now = Date.now();
  const since = (days: number) => users.filter((u) => now - new Date(u.createdAt).getTime() <= days * 86400000).length;
  const recent = [...users]
    .filter((u) => !isNaN(new Date(u.createdAt).getTime()))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  const count = (fn: (p: (typeof prefs)[number]) => boolean) => prefs.filter(fn).length;
  const featureName = (key: string) => (key === 'start' ? '/start' : t(lang, `buttons.${key}`));

  const lines = [
    k('title'),
    '',
    k('users', { total: users.length, week: since(7), month: since(30) }),
    k('active', { today: usage.activeToday, week: usage.active7, month: usage.active30 }),
    '',
    k('languages', { uk: count((p) => p.lang === 'uk'), ru: count((p) => p.lang === 'ru') }),
    k('subscriptions', { magnetic: count((p) => p.notify?.magnetic === true), solar: count((p) => p.notify?.solar === true) }),
    k('profiles', {
      solar: count((p) => !!p.solar),
      birthdate: count((p) => !!p.birthdate),
      hd: count((p) => !!p.humanDesign),
    }),
    '',
    k('features_title'),
  ];
  if (!usage.features7.length) lines.push(k('no_data'));
  for (const [key, n] of usage.features7) lines.push(`• ${featureName(key)}: ${n}`);

  lines.push('', k('recent_title'));
  if (!recent.length) lines.push(k('no_data'));
  for (const u of recent) lines.push(`• ${u.username} (${formatDate(u.createdAt, lang)})`);

  lines.push('', k('note'));
  return lines.join('\n');
}

export function registerStatsHandlers(bot: Telegraf): void {
  bot.hears(allLangs('buttons.stats'), async (ctx) => {
    const lang = await getLang(ctx.from.id);
    if (ctx.from.id !== config.bot.adminId) {
      await ctx.reply(t(lang, 'common.no_permission'));
      return;
    }
    try {
      await ctx.reply(await buildReport(lang));
    } catch (error) {
      console.error('Stats report failed:', error instanceof Error ? error.message : error);
      await ctx.reply(t(lang, 'stats.error'));
    }
  });
}
