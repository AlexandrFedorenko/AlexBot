import { Context, Markup, Telegraf } from 'telegraf';
import { InlineKeyboardButton } from 'telegraf/typings/core/types/typegram';
import { BotContext, User } from '../types';
import { allLangs, t } from '../utils/i18n';
import { getLang } from '../services/prefs.service';
import { config } from '../config/env';
import { BROADCASTS, BroadcastDefinition, formatBroadcastTime, getBroadcastDefinition } from '../config/broadcasts';
import { loadUsers } from '../services/users.service';
import {
  getSettings,
  resolveBroadcast,
  resetBroadcastText,
  toggleTester,
  updateBroadcast,
} from '../services/settings.service';
import { renderBroadcastText, sendToUsers } from '../services/scheduler.service';
import { stateManager } from '../utils/state.manager';

/**
 * Admin "⚙️ Настройки" menu: view and manage scheduled broadcasts, testers
 * and send a test of any broadcast to selected users — everything via inline buttons.
 *
 * Callback data prefixes:
 *  st:*  — settings screens
 *  ts:*  — test send flow
 */

const PAGE_SIZE = 8;
// Leaves room for the preview header within Telegram's 4096 character limit
const MAX_TEXT_LENGTH = 3500;

interface TestSession {
  broadcastId: string;
  selected: Set<number>;
}

const testSessions = new Map<number, TestSession>();

type Keyboard = ReturnType<typeof Markup.inlineKeyboard>;

function isAdmin(ctx: Context): boolean {
  return ctx.from?.id === config.bot.adminId;
}

/**
 * Edit the current message (when called from a button) or send a new one.
 */
async function show(ctx: Context, text: string, keyboard: Keyboard): Promise<void> {
  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(text, keyboard);
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('message is not modified')) return;
      // Message too old or deleted — fall back to a new one
    }
  }
  await ctx.reply(text, keyboard);
}

/**
 * Date of the next run of a broadcast, used to render previews with the right {year}.
 */
function nextOccurrence(def: BroadcastDefinition, now: Date = new Date()): Date {
  const candidate = new Date(now.getFullYear(), def.month - 1, def.day, def.hour, def.minute, 0);
  if (candidate.getTime() <= now.getTime()) {
    candidate.setFullYear(candidate.getFullYear() + 1);
  }
  return candidate;
}

function userLabel(user: User): string {
  return user.username || String(user.telegramId);
}

function paginate<T>(items: T[], page: number): { pageItems: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), pages - 1);
  return {
    pageItems: items.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE),
    page: safePage,
    pages,
  };
}

function navRow(prefix: string, page: number, pages: number): InlineKeyboardButton[] {
  if (pages <= 1) return [];
  const row: InlineKeyboardButton[] = [];
  if (page > 0) row.push(Markup.button.callback('◀️', `${prefix}:${page - 1}`));
  row.push(Markup.button.callback(`${page + 1}/${pages}`, 'noop'));
  if (page < pages - 1) row.push(Markup.button.callback('▶️', `${prefix}:${page + 1}`));
  return row;
}

/* ---------- Screens ---------- */

async function showSettingsMenu(ctx: Context): Promise<void> {
  await show(
    ctx,
    '⚙️ Настройки\n\nЗдесь можно посмотреть запланированные рассылки, выбрать тестеров и отправить тест.',
    Markup.inlineKeyboard([
      [Markup.button.callback('📅 Рассылки', 'st:list')],
      [Markup.button.callback('👥 Тестеры', 'st:tp:0')],
      [Markup.button.callback('✖️ Закрыть', 'st:close')],
    ])
  );
}

/**
 * List of broadcasts. In "test" mode a click goes straight to the test send flow.
 */
async function showBroadcastList(ctx: Context, mode: 'settings' | 'test'): Promise<void> {
  const settings = await getSettings();
  const rows = BROADCASTS.map((def) => {
    const resolved = resolveBroadcast(def, settings);
    const status = resolved.enabled ? '✅' : '⏸';
    const audience = resolved.audience === 'all' ? 'всем' : 'тестерам';
    const action = mode === 'settings' ? `st:b:${def.id}` : `ts:pick:${def.id}`;
    return [Markup.button.callback(`${status} ${def.emoji} ${formatBroadcastTime(def)} · ${audience}`, action)];
  });

  rows.push(
    mode === 'settings'
      ? [Markup.button.callback('⬅️ Назад', 'st:menu')]
      : [Markup.button.callback('✖️ Закрыть', 'st:close')]
  );

  const title =
    mode === 'settings'
      ? '📅 Запланированные рассылки\n\nНажмите на рассылку, чтобы увидеть текст и настроить её.'
      : '🧪 Тестовая рассылка\n\nВыберите сообщение, которое хотите отправить на проверку.';

  await show(ctx, title, Markup.inlineKeyboard(rows));
}

async function showBroadcastDetail(ctx: Context, id: string): Promise<void> {
  const def = getBroadcastDefinition(id);
  if (!def) return showBroadcastList(ctx, 'settings');

  const settings = await getSettings();
  const resolved = resolveBroadcast(def, settings);
  const preview = renderBroadcastText(resolved.text, nextOccurrence(def));

  let audienceLine: string;
  if (resolved.audience === 'all') {
    const users = await loadUsers();
    audienceLine = `👥 всем пользователям (${users.length})`;
  } else {
    audienceLine = `🧪 только тестерам (${settings.testers.length})`;
  }

  const lines = [
    `${def.emoji} ${formatBroadcastTime(def)}`,
    '',
    `Статус: ${resolved.enabled ? '✅ включена' : '⏸ выключена'}`,
    `Кому: ${audienceLine}`,
    `Текст: ${resolved.isCustomText ? 'свой' : 'стандартный'}`,
  ];
  if (resolved.audience === 'testers' && settings.testers.length === 0) {
    lines.push('', '⚠️ Тестеры не выбраны, рассылка никому не уйдёт.');
  }
  lines.push('', 'Превью:', '———', preview);

  const rows: InlineKeyboardButton[][] = [
    [
      Markup.button.callback(resolved.enabled ? '⏸ Выключить' : '✅ Включить', `st:en:${id}`),
      Markup.button.callback(resolved.audience === 'all' ? '🧪 Только тестерам' : '👥 Всем', `st:au:${id}`),
    ],
    [Markup.button.callback('🧪 Отправить тест сейчас', `ts:pick:${id}`)],
    [Markup.button.callback('✏️ Изменить текст', `st:ed:${id}`)],
  ];
  if (resolved.isCustomText) {
    rows.push([Markup.button.callback('↩️ Вернуть стандартный текст', `st:rs:${id}`)]);
  }
  rows.push([Markup.button.callback('⬅️ К списку', 'st:list')]);

  await show(ctx, lines.join('\n'), Markup.inlineKeyboard(rows));
}

async function showTesters(ctx: Context, page: number): Promise<void> {
  const [users, settings] = await Promise.all([loadUsers(), getSettings()]);
  const { pageItems, page: safePage, pages } = paginate(users, page);

  const rows: InlineKeyboardButton[][] = pageItems.map((user) => {
    const checked = settings.testers.includes(Number(user.telegramId));
    return [
      Markup.button.callback(
        `${checked ? '☑️' : '⬜'} ${userLabel(user)}`,
        `st:tt:${user.telegramId}:${safePage}`
      ),
    ];
  });
  const nav = navRow('st:tp', safePage, pages);
  if (nav.length) rows.push(nav);
  rows.push([Markup.button.callback('⬅️ Назад', 'st:menu')]);

  const text =
    users.length === 0
      ? '👥 Тестеры\n\nВ базе пока нет пользователей.'
      : `👥 Тестеры (выбрано ${settings.testers.length})\n\nОтметьте пользователей, которые получают рассылки в режиме «только тестерам».`;

  await show(ctx, text, Markup.inlineKeyboard(rows));
}

async function showTestRecipients(ctx: Context, page: number): Promise<void> {
  const adminId = ctx.from!.id;
  const session = testSessions.get(adminId);
  const def = session && getBroadcastDefinition(session.broadcastId);
  if (!session || !def) return showBroadcastList(ctx, 'test');

  const users = await loadUsers();
  const { pageItems, page: safePage, pages } = paginate(users, page);

  const rows: InlineKeyboardButton[][] = pageItems.map((user) => {
    const checked = session.selected.has(Number(user.telegramId));
    return [
      Markup.button.callback(`${checked ? '☑️' : '⬜'} ${userLabel(user)}`, `ts:t:${user.telegramId}:${safePage}`),
    ];
  });
  const nav = navRow('ts:p', safePage, pages);
  if (nav.length) rows.push(nav);
  rows.push([
    Markup.button.callback('🙋 Только я', `ts:me:${safePage}`),
    Markup.button.callback('🧪 Тестеры', `ts:tst:${safePage}`),
  ]);
  rows.push([
    Markup.button.callback('✅ Выбрать всех', `ts:all:${safePage}`),
    Markup.button.callback('⬜ Снять все', `ts:none:${safePage}`),
  ]);
  rows.push([
    Markup.button.callback('❌ Отмена', 'ts:cancel'),
    Markup.button.callback('Далее ➡️', 'ts:go'),
  ]);

  await show(
    ctx,
    `🧪 Тест: ${def.emoji} ${formatBroadcastTime(def)}\n\nВыберите, кому отправить (выбрано ${session.selected.size}):`,
    Markup.inlineKeyboard(rows)
  );
}

async function showTestConfirm(ctx: Context): Promise<void> {
  const adminId = ctx.from!.id;
  const session = testSessions.get(adminId);
  const def = session && getBroadcastDefinition(session.broadcastId);
  if (!session || !def) return showBroadcastList(ctx, 'test');

  const [users, settings] = await Promise.all([loadUsers(), getSettings()]);
  const resolved = resolveBroadcast(def, settings);
  const names = [...session.selected].map((id) => {
    const user = users.find((u) => Number(u.telegramId) === id);
    if (user) return userLabel(user);
    return id === adminId ? 'вы' : String(id);
  });

  const text = [
    `🧪 Тест: ${def.emoji} ${formatBroadcastTime(def)}`,
    '',
    `Получатели (${names.length}): ${names.join(', ')}`,
    '',
    'Текст:',
    '———',
    renderBroadcastText(resolved.text, nextOccurrence(def)),
  ].join('\n');

  await show(
    ctx,
    text,
    Markup.inlineKeyboard([
      [Markup.button.callback('✅ Отправить', 'ts:send')],
      [Markup.button.callback('⬅️ Изменить получателей', 'ts:p:0')],
      [Markup.button.callback('❌ Отмена', 'ts:cancel')],
    ])
  );
}

/* ---------- Registration ---------- */

/**
 * Handle a text message when the admin is editing a broadcast text.
 * Returns true if the message was consumed.
 */
export async function handleSettingsText(ctx: BotContext): Promise<boolean> {
  if (!ctx.from || !isAdmin(ctx) || !ctx.message || !('text' in ctx.message)) return false;

  const state = stateManager.getUserState(ctx.from.id);
  if (!state.editBroadcastId) return false;

  const id = state.editBroadcastId;
  stateManager.updateUserState(ctx.from.id, { editBroadcastId: undefined });

  const newText = ctx.message.text.trim();
  if (!newText) {
    await ctx.reply('Текст пустой, ничего не изменено.');
  } else if (newText.length > MAX_TEXT_LENGTH) {
    await ctx.reply(`Текст слишком длинный (${newText.length} символов, максимум ${MAX_TEXT_LENGTH}). Ничего не изменено.`);
  } else {
    await updateBroadcast(id, { text: newText });
    await ctx.reply('✅ Текст сохранён.');
  }
  await showBroadcastDetail(ctx, id);
  return true;
}

export function registerSettingsHandlers(bot: Telegraf): void {
  bot.hears(allLangs('buttons.settings'), async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply(t(await getLang(ctx.from.id), 'common.no_permission'));
      return;
    }
    await showSettingsMenu(ctx);
  });

  bot.hears(allLangs('buttons.test_broadcast'), async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply(t(await getLang(ctx.from.id), 'common.no_permission'));
      return;
    }
    await showBroadcastList(ctx, 'test');
  });

  // Only the admin may press settings / test buttons
  bot.action(/^(st|ts):/, async (ctx, next) => {
    if (!isAdmin(ctx)) {
      await ctx.answerCbQuery(t(await getLang(ctx.from?.id), 'common.no_permission'), { show_alert: true });
      return;
    }
    await next();
    await ctx.answerCbQuery().catch(() => undefined);
  });

  bot.action('noop', (ctx) => ctx.answerCbQuery());

  /* Settings */
  bot.action('st:menu', (ctx) => showSettingsMenu(ctx));
  bot.action('st:list', (ctx) => showBroadcastList(ctx, 'settings'));
  bot.action('st:close', async (ctx) => {
    await ctx.deleteMessage().catch(() => undefined);
  });
  bot.action(/^st:b:(\w+)$/, (ctx) => showBroadcastDetail(ctx, ctx.match[1]));

  bot.action(/^st:en:(\w+)$/, async (ctx) => {
    const def = getBroadcastDefinition(ctx.match[1]);
    if (!def) return;
    const resolved = resolveBroadcast(def, await getSettings());
    await updateBroadcast(def.id, { enabled: !resolved.enabled });
    await showBroadcastDetail(ctx, def.id);
  });

  bot.action(/^st:au:(\w+)$/, async (ctx) => {
    const def = getBroadcastDefinition(ctx.match[1]);
    if (!def) return;
    const resolved = resolveBroadcast(def, await getSettings());
    await updateBroadcast(def.id, { audience: resolved.audience === 'all' ? 'testers' : 'all' });
    await showBroadcastDetail(ctx, def.id);
  });

  bot.action(/^st:ed:(\w+)$/, async (ctx) => {
    const def = getBroadcastDefinition(ctx.match[1]);
    if (!def) return;
    const resolved = resolveBroadcast(def, await getSettings());
    stateManager.updateUserState(ctx.from!.id, { editBroadcastId: def.id });
    await show(
      ctx,
      `✏️ Отправьте новый текст для «${def.label}» одним сообщением.\n` +
        'Можно использовать {year} (год) и {countdown} (сколько осталось до Нового года).\n\n' +
        `Текущий текст:\n———\n${resolved.text}`,
      Markup.inlineKeyboard([[Markup.button.callback('❌ Отмена', `st:ec:${def.id}`)]])
    );
  });

  bot.action(/^st:ec:(\w+)$/, async (ctx) => {
    stateManager.updateUserState(ctx.from!.id, { editBroadcastId: undefined });
    await showBroadcastDetail(ctx, ctx.match[1]);
  });

  bot.action(/^st:rs:(\w+)$/, async (ctx) => {
    await resetBroadcastText(ctx.match[1]);
    await showBroadcastDetail(ctx, ctx.match[1]);
  });

  bot.action(/^st:tp:(\d+)$/, (ctx) => showTesters(ctx, Number(ctx.match[1])));

  bot.action(/^st:tt:(\d+):(\d+)$/, async (ctx) => {
    await toggleTester(Number(ctx.match[1]));
    await showTesters(ctx, Number(ctx.match[2]));
  });

  /* Test send */
  bot.action(/^ts:pick:(\w+)$/, async (ctx) => {
    const def = getBroadcastDefinition(ctx.match[1]);
    if (!def) return;
    testSessions.set(ctx.from!.id, { broadcastId: def.id, selected: new Set() });
    await showTestRecipients(ctx, 0);
  });

  bot.action(/^ts:p:(\d+)$/, (ctx) => showTestRecipients(ctx, Number(ctx.match[1])));

  bot.action(/^ts:t:(\d+):(\d+)$/, async (ctx) => {
    const session = testSessions.get(ctx.from!.id);
    if (session) {
      const id = Number(ctx.match[1]);
      if (session.selected.has(id)) session.selected.delete(id);
      else session.selected.add(id);
    }
    await showTestRecipients(ctx, Number(ctx.match[2]));
  });

  bot.action(/^ts:(me|tst|all|none):(\d+)$/, async (ctx) => {
    const session = testSessions.get(ctx.from!.id);
    if (session) {
      const mode = ctx.match[1];
      if (mode === 'me') {
        session.selected = new Set([ctx.from!.id]);
      } else if (mode === 'tst') {
        session.selected = new Set((await getSettings()).testers);
      } else if (mode === 'all') {
        session.selected = new Set((await loadUsers()).map((u) => Number(u.telegramId)));
      } else {
        session.selected = new Set();
      }
    }
    await showTestRecipients(ctx, Number(ctx.match[2]));
  });

  bot.action('ts:go', async (ctx) => {
    const session = testSessions.get(ctx.from!.id);
    if (session && session.selected.size === 0) {
      await ctx.answerCbQuery('Выберите хотя бы одного получателя', { show_alert: true });
      return;
    }
    await showTestConfirm(ctx);
  });

  bot.action('ts:send', async (ctx) => {
    const session = testSessions.get(ctx.from!.id);
    const def = session && getBroadcastDefinition(session.broadcastId);
    if (!session || !def) return showBroadcastList(ctx, 'test');

    testSessions.delete(ctx.from!.id);
    // Answer right away: sending may take longer than Telegram waits for a button response
    await ctx.answerCbQuery('Отправляю...').catch(() => undefined);
    const back = Markup.inlineKeyboard([[Markup.button.callback('⬅️ К рассылке', `st:b:${def.id}`)]]);

    await show(ctx, `⏳ Отправляю ${session.selected.size} получателям...`, Markup.inlineKeyboard([]));
    const resolved = resolveBroadcast(def, await getSettings());
    const report = await sendToUsers(
      bot,
      [...session.selected],
      renderBroadcastText(resolved.text, nextOccurrence(def))
    );

    const total = report.sent + report.failed;
    let text = `✅ Тест «${def.label}» отправлен: ${report.sent} из ${total}.`;
    if (report.failed > 0) {
      text += `\n⚠️ Не доставлено: ${report.failed} (пользователь мог заблокировать бота).`;
    }
    await show(ctx, text, back);
  });

  bot.action('ts:cancel', async (ctx) => {
    const session = testSessions.get(ctx.from!.id);
    testSessions.delete(ctx.from!.id);
    const id = session?.broadcastId;
    await show(
      ctx,
      'Тестовая отправка отменена.',
      Markup.inlineKeyboard(id ? [[Markup.button.callback('⬅️ К рассылке', `st:b:${id}`)]] : [])
    );
  });
}
