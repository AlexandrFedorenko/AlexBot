import { Markup, Telegraf } from 'telegraf';
import { BotContext } from '../types';
import { config } from '../config/env';
import { getLang, getPrefs, updatePrefs } from '../services/prefs.service';
import { stateManager } from '../utils/state.manager';
import {
  BirthDate,
  birthdayNumber,
  formatBirthDate,
  lifePathNumber,
  nameNumbers,
  parseBirthDate,
  personalDayNumber,
  personalMonthNumber,
  personalYearNumber,
  pythagorasSquare,
} from '../utils/numerology';
import { allLangs, Lang, t } from '../utils/i18n';

function todayInTimezone(): { day: number; month: number; year: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone, year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value])
  );
  return { day: Number(parts.day), month: Number(parts.month), year: Number(parts.year) };
}

/** Meaning of a core number; master numbers fall back to their reduced digit for "day"-type texts. */
function meaning(lang: Lang, number: number): string {
  return t(lang, `numerology.life.${number}`);
}

function squareSection(lang: Lang, birth: BirthDate): string {
  const square = pythagorasSquare(birth);
  const cell = (d: number) => (square.counts[d] ? String(d).repeat(square.counts[d]) : '—');

  // Classic 3×3 layout: columns 1-2-3 / 4-5-6 / 7-8-9
  const grid = [
    [1, 4, 7],
    [2, 5, 8],
    [3, 6, 9],
  ]
    .map((row) => row.map((d) => cell(d).padEnd(6, ' ')).join('| '))
    .join('\n');

  const lines = [t(lang, 'numerology.square_title', { working: square.working.join(', ') }), grid, ''];
  for (let d = 1; d <= 9; d++) {
    const level = Math.min(square.counts[d], 4);
    lines.push(`${d} · ${t(lang, `numerology.cells.${d}`)} (${cell(d)}): ${t(lang, `numerology.square.${d}.${level}`)}`);
  }
  lines.push('', t(lang, 'numerology.square_hint'));
  return lines.join('\n');
}

function nameSection(lang: Lang, fullName: string): string | null {
  const numbers = nameNumbers(fullName);
  if (!numbers) return null;
  return [
    t(lang, 'numerology.name_title', { name: fullName }),
    '',
    t(lang, 'numerology.expression', { number: numbers.expression, text: meaning(lang, numbers.expression) }),
    '',
    t(lang, 'numerology.soul_urge', { number: numbers.soulUrge, text: meaning(lang, numbers.soulUrge) }),
    '',
    t(lang, 'numerology.personality', { number: numbers.personality, text: meaning(lang, numbers.personality) }),
  ].join('\n');
}

async function askBirthdate(ctx: BotContext, lang: Lang): Promise<void> {
  stateManager.updateUserState(ctx.from!.id, { awaiting: 'birthdate' });
  await ctx.reply(t(lang, 'numerology.ask_birthdate'));
}

async function askName(ctx: BotContext, lang: Lang): Promise<void> {
  stateManager.updateUserState(ctx.from!.id, { awaiting: 'full_name' });
  await ctx.reply(t(lang, 'numerology.ask_name'));
}

async function showReading(ctx: BotContext, lang: Lang): Promise<void> {
  const prefs = await getPrefs(ctx.from!.id);
  const birth = prefs.birthdate ? parseBirthDate(prefs.birthdate) : null;
  if (!birth) {
    await askBirthdate(ctx, lang);
    return;
  }

  const today = todayInTimezone();
  const life = lifePathNumber(birth);
  const bday = birthdayNumber(birth);
  const year = personalYearNumber(birth, today.year);
  const month = personalMonthNumber(birth, today);
  const day = personalDayNumber(birth, today);

  // Part 1: numbers by date and forecast
  const main = [
    t(lang, 'numerology.title', { date: formatBirthDate(birth) }),
    '',
    t(lang, 'numerology.life_path', { number: life, text: meaning(lang, life) }),
    '',
    t(lang, 'numerology.birthday_number', { number: bday, text: meaning(lang, bday) }),
    '',
    t(lang, 'numerology.personal_year', { number: year, text: t(lang, `numerology.year.${year}`) }),
    '',
    t(lang, 'numerology.personal_month', { number: month, text: t(lang, `numerology.day.${month}`) }),
    '',
    t(lang, 'numerology.personal_day', { number: day, text: t(lang, `numerology.day.${day}`) }),
  ].join('\n');
  await ctx.reply(main);

  // Part 2: Pythagoras square
  await ctx.reply(squareSection(lang, birth));

  // Part 3: name numbers (optional)
  const name = prefs.fullName ? nameSection(lang, prefs.fullName) : null;
  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback(t(lang, name ? 'numerology.change_name' : 'numerology.add_name'), 'nm:name')],
    [Markup.button.callback(t(lang, 'numerology.change_date'), 'nm:change')],
  ]);
  await ctx.reply(`${name ? `${name}\n\n` : ''}${t(lang, 'numerology.disclaimer')}`, keyboard);
}

/**
 * Handle typed birth date or full name. Returns true if consumed.
 */
export async function handleNumerologyText(ctx: BotContext, text: string): Promise<boolean> {
  const userId = ctx.from!.id;
  const awaiting = stateManager.getUserState(userId).awaiting;
  if (awaiting !== 'birthdate' && awaiting !== 'full_name') return false;
  const lang = await getLang(userId);

  if (awaiting === 'birthdate') {
    const birth = parseBirthDate(text);
    if (!birth) {
      await ctx.reply(t(lang, 'numerology.bad_date'));
      return true;
    }
    stateManager.updateUserState(userId, { awaiting: undefined });
    await updatePrefs(userId, { birthdate: formatBirthDate(birth) });
  } else {
    const fullName = text.trim().replace(/\s+/g, ' ').slice(0, 100);
    if (!nameNumbers(fullName)) {
      await ctx.reply(t(lang, 'numerology.bad_name'));
      return true;
    }
    stateManager.updateUserState(userId, { awaiting: undefined });
    await updatePrefs(userId, { fullName });
  }

  await showReading(ctx, lang);
  return true;
}

export function registerNumerologyHandlers(bot: Telegraf): void {
  bot.hears(allLangs('buttons.numerology'), async (ctx) => {
    await showReading(ctx, await getLang(ctx.from.id));
  });

  bot.action('nm:change', async (ctx) => {
    await ctx.answerCbQuery();
    await askBirthdate(ctx, await getLang(ctx.from!.id));
  });

  bot.action('nm:name', async (ctx) => {
    await ctx.answerCbQuery();
    await askName(ctx, await getLang(ctx.from!.id));
  });
}
