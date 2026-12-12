import { Markup, Telegraf } from 'telegraf';
import { BotContext } from '../types';
import { BirthData, getLang, getPrefs, updatePrefs } from '../services/prefs.service';
import { geocodeCity } from '../services/solar.service';
import { stateManager } from '../utils/state.manager';
import { formatBirthDate, parseBirthDate } from '../utils/numerology';
import { calculateChart, CENTERS, HdChart, localToUtc } from '../utils/humandesign';
import { allLangs, Lang, t } from '../utils/i18n';

const charts = new Map<string, HdChart>();

/** Charts never change for the same birth data, so they are cached in memory. */
function chartFor(birth: BirthData): HdChart {
  const key = `${birth.date} ${birth.time} ${birth.timezone}`;
  const cached = charts.get(key);
  if (cached) return cached;
  const [day, month, year] = birth.date.split('.').map(Number);
  const [hour, minute] = birth.time.split(':').map(Number);
  const chart = calculateChart(localToUtc(year, month, day, hour, minute, birth.timezone));
  charts.set(key, chart);
  return chart;
}

function parseTime(text: string): string | null {
  const match = text.trim().match(/^(\d{1,2})[:.\-\s](\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function summary(lang: Lang, birth: BirthData, chart: HdChart): string {
  const k = (key: string, params?: Record<string, string | number>) => t(lang, `human_design.${key}`, params);
  const [pLine, dLine] = chart.profile.split('/');
  const [ps, pe, ds, de] = chart.cross;
  return [
    k('title', { date: birth.date, time: birth.time, place: birth.place }),
    '',
    `✨ ${k('type', { name: k(`types.${chart.type}.name`) })}`,
    k(`types.${chart.type}.text`),
    '',
    k('strategy', { text: k(`types.${chart.type}.strategy`) }),
    k('signature', { text: k(`types.${chart.type}.signature`) }),
    k('not_self', { text: k(`types.${chart.type}.not_self`) }),
    '',
    k('authority', { name: k(`authorities.${chart.authority}.name`), text: k(`authorities.${chart.authority}.text`) }),
    '',
    k('profile', {
      profile: chart.profile,
      name: `${k(`line_names.${pLine}`)} / ${k(`line_names.${dLine}`)}`,
      line1: k(`lines.${pLine}`),
      line2: k(`lines.${dLine}`),
    }),
    '',
    k('definition', { name: k(`definitions.${chart.definition}.name`), text: k(`definitions.${chart.definition}.text`) }),
    '',
    k('cross', { angle: k(`angle.${chart.angle}`), gates: `${ps}/${pe} | ${ds}/${de}` }),
  ].join('\n');
}

function centersAndChannels(lang: Lang, chart: HdChart): string {
  const k = (key: string) => t(lang, `human_design.${key}`);
  const defined = new Set(chart.definedCenters);
  const lines = [k('centers_title'), '', k('defined')];
  for (const c of CENTERS.filter((c) => defined.has(c))) lines.push(`🟧 ${k(`centers.${c}.name`)}: ${k(`centers.${c}.defined`)}`);
  if (!defined.size) lines.push('—');
  lines.push('', k('open'));
  for (const c of CENTERS.filter((c) => !defined.has(c))) lines.push(`⬜ ${k(`centers.${c}.name`)}: ${k(`centers.${c}.open`)}`);

  lines.push('', k('channels_title'));
  if (!chart.channels.length) lines.push(k('no_channels'));
  for (const [a, b] of chart.channels) lines.push(`• ${a}–${b} ${k(`channels.${a}-${b}`)}`);
  return lines.join('\n');
}

function gatesDetails(lang: Lang, chart: HdChart): string {
  const k = (key: string) => t(lang, `human_design.${key}`);
  const p = lang === 'uk' ? 'О' : 'Л';
  const lines = [k('gates_title'), k('gates_hint'), ''];
  chart.personality.forEach((pa, i) => {
    const da = chart.design[i];
    lines.push(`${k(`planets.${pa.planet}`)}: ${p} ${pa.gate}.${pa.line} · Д ${da.gate}.${da.line}`);
  });
  lines.push('');
  for (const gate of chart.gates) lines.push(`${gate} · ${k(`gates.${gate}`)}`);
  return lines.join('\n');
}

async function askDate(ctx: BotContext, lang: Lang): Promise<void> {
  stateManager.updateUserState(ctx.from!.id, { awaiting: 'hd_date', hdDraft: {} });
  await ctx.reply(t(lang, 'human_design.ask_date'));
}

async function showChart(ctx: BotContext, lang: Lang): Promise<void> {
  const birth = (await getPrefs(ctx.from!.id)).humanDesign;
  if (!birth) {
    await askDate(ctx, lang);
    return;
  }

  let chart: HdChart;
  try {
    chart = chartFor(birth);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('Human Design calculation failed:', message);
    await ctx.reply(t(lang, 'human_design.error'));
    return;
  }

  await ctx.reply(summary(lang, birth, chart));
  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback(t(lang, 'human_design.show_gates'), 'hd:gates')],
    [Markup.button.callback(t(lang, 'human_design.change'), 'hd:change')],
  ]);
  await ctx.reply(`${centersAndChannels(lang, chart)}\n\n${t(lang, 'human_design.disclaimer')}`, keyboard);
}

/**
 * Handle typed birth date, time and place. Returns true if consumed.
 */
export async function handleHumanDesignText(ctx: BotContext, text: string): Promise<boolean> {
  const userId = ctx.from!.id;
  const state = stateManager.getUserState(userId);
  if (state.awaiting !== 'hd_date' && state.awaiting !== 'hd_time' && state.awaiting !== 'hd_place') return false;
  const lang = await getLang(userId);
  const draft = state.hdDraft || {};

  if (state.awaiting === 'hd_date') {
    const birth = parseBirthDate(text);
    if (!birth) {
      await ctx.reply(t(lang, 'human_design.bad_date'));
      return true;
    }
    stateManager.updateUserState(userId, { awaiting: 'hd_time', hdDraft: { date: formatBirthDate(birth) } });
    await ctx.reply(t(lang, 'human_design.ask_time'));
    return true;
  }

  if (state.awaiting === 'hd_time') {
    const time = parseTime(text);
    if (!time) {
      await ctx.reply(t(lang, 'human_design.bad_time'));
      return true;
    }
    stateManager.updateUserState(userId, { awaiting: 'hd_place', hdDraft: { ...draft, time } });
    await ctx.reply(t(lang, 'human_design.ask_place'));
    return true;
  }

  // hd_place
  if (!draft.date || !draft.time) {
    await askDate(ctx, lang);
    return true;
  }
  let found: Awaited<ReturnType<typeof geocodeCity>> = null;
  try {
    found = await geocodeCity(text.trim().slice(0, 100), lang);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('Geocoding failed:', message);
  }
  if (!found?.timezone) {
    await ctx.reply(t(lang, 'human_design.place_not_found'));
    return true;
  }

  stateManager.updateUserState(userId, { awaiting: undefined, hdDraft: undefined });
  await updatePrefs(userId, {
    humanDesign: { date: draft.date, time: draft.time, place: found.place, timezone: found.timezone },
  });
  await showChart(ctx, lang);
  return true;
}

export function registerHumanDesignHandlers(bot: Telegraf): void {
  bot.hears(allLangs('buttons.human_design'), async (ctx) => {
    await showChart(ctx, await getLang(ctx.from.id));
  });

  bot.action('hd:change', async (ctx) => {
    await ctx.answerCbQuery();
    await askDate(ctx, await getLang(ctx.from!.id));
  });

  bot.action('hd:gates', async (ctx) => {
    await ctx.answerCbQuery();
    const lang = await getLang(ctx.from!.id);
    const birth = (await getPrefs(ctx.from!.id)).humanDesign;
    if (!birth) {
      await askDate(ctx, lang);
      return;
    }
    try {
      await ctx.reply(gatesDetails(lang, chartFor(birth)));
    } catch {
      await ctx.reply(t(lang, 'human_design.error'));
    }
  });
}
