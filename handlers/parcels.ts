import { Markup, Telegraf } from 'telegraf';
import { InlineKeyboardButton } from 'telegraf/typings/core/types/typegram';
import { BotContext } from '../types';
import { getLang, getPrefs, updatePrefs } from '../services/prefs.service';
import {
  addParcel,
  deleteParcel,
  detectCarrier,
  getActiveParcels,
  getUserParcels,
  isCarrierConfigured,
  isValidNumber,
  MAX_PARCELS_PER_USER,
  normalizeNumber,
  Parcel,
  ParcelStatus,
  QuotaExceededError,
  refreshParcels,
  TrackResult,
} from '../services/parcels.service';
import { stateManager } from '../utils/state.manager';
import { allLangs, Lang, t } from '../utils/i18n';

const STATUS_ICONS: Record<ParcelStatus, string> = {
  NotFound: '❔',
  InfoReceived: '📝',
  InTransit: '🚚',
  Expired: '⌛',
  AvailableForPickup: '📬',
  OutForDelivery: '🛵',
  DeliveryFailure: '⚠️',
  Delivered: '✅',
  Exception: '❗',
};

function carrierName(lang: Lang, parcel: Pick<Parcel, 'carrier'>): string {
  return t(lang, parcel.carrier === 'np' ? 'parcels.carrier_np' : 'parcels.carrier_other');
}

function statusText(lang: Lang, status: ParcelStatus | undefined, details: string | undefined): string {
  if (!status) return t(lang, 'parcels.no_status');
  const base = t(lang, `parcels.status.${status}`);
  return details ? `${base}\n   ${details}` : base;
}

function notificationsEnabled(notify: { parcels?: boolean } | undefined): boolean {
  return notify?.parcels !== false;
}

async function renderList(userId: number, lang: Lang): Promise<{ text: string; keyboard: ReturnType<typeof Markup.inlineKeyboard> }> {
  const [parcels, prefs] = await Promise.all([getUserParcels(userId), getPrefs(userId)]);

  const lines = [t(lang, 'parcels.title'), ''];
  if (parcels.length === 0) {
    lines.push(t(lang, 'parcels.empty'));
  } else {
    parcels.forEach((p) => {
      lines.push(
        t(lang, 'parcels.item', {
          icon: p.status ? STATUS_ICONS[p.status] : '❔',
          number: p.number,
          carrier: carrierName(lang, p),
          status: statusText(lang, p.status, p.details),
        })
      );
    });
  }

  const rows: InlineKeyboardButton[][] = parcels.map((p) => [
    Markup.button.callback(`${t(lang, 'parcels.delete')} ${p.number}`, `pc:d:${p.id}`),
  ]);
  rows.push([
    Markup.button.callback(t(lang, 'parcels.add'), 'pc:add'),
    Markup.button.callback(t(lang, 'parcels.refresh'), 'pc:refresh'),
  ]);
  rows.push([
    Markup.button.callback(
      t(lang, notificationsEnabled(prefs.notify) ? 'parcels.notify_on' : 'parcels.notify_off'),
      'pc:notify'
    ),
  ]);

  return { text: lines.join('\n'), keyboard: Markup.inlineKeyboard(rows) };
}

export async function showParcels(ctx: BotContext, lang: Lang, edit = false): Promise<void> {
  const { text, keyboard } = await renderList(ctx.from!.id, lang);
  if (edit && ctx.callbackQuery) {
    try {
      await ctx.editMessageText(text, keyboard);
      return;
    } catch {
      // fall through to a new message
    }
  }
  await ctx.reply(text, keyboard);
}

/**
 * Handle a typed parcel number. Returns true if consumed.
 */
export async function handleParcelText(ctx: BotContext, text: string): Promise<boolean> {
  const userId = ctx.from!.id;
  if (stateManager.getUserState(userId).awaiting !== 'parcel_number') return false;
  const lang = await getLang(userId);

  const number = normalizeNumber(text);
  if (!isValidNumber(number)) {
    await ctx.reply(t(lang, 'parcels.bad_number'));
    return true;
  }
  stateManager.updateUserState(userId, { awaiting: undefined });

  const carrier = detectCarrier(number);
  if (!isCarrierConfigured(carrier)) {
    await ctx.reply(t(lang, 'common.feature_disabled'));
    return true;
  }

  const existing = await getUserParcels(userId);
  if (existing.some((p) => p.number === number)) {
    await ctx.reply(t(lang, 'parcels.already'));
    return true;
  }
  if (existing.length >= MAX_PARCELS_PER_USER) {
    await ctx.reply(t(lang, 'parcels.limit', { limit: MAX_PARCELS_PER_USER }));
    return true;
  }

  try {
    const parcel = await addParcel(userId, number);
    await ctx.reply(t(lang, 'parcels.added', { number, carrier: carrierName(lang, parcel) }));
    await showParcels(ctx, lang);
  } catch (error) {
    if (error instanceof QuotaExceededError) {
      await ctx.reply(t(lang, 'parcels.quota'));
    } else {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error(`[Parcels] Add ${number} failed:`, message);
      await ctx.reply(t(lang, 'parcels.add_error'));
    }
  }
  return true;
}

export function registerParcelHandlers(bot: Telegraf): void {
  bot.hears(allLangs('buttons.parcels'), async (ctx) => {
    await showParcels(ctx, await getLang(ctx.from.id));
  });

  bot.action('pc:add', async (ctx) => {
    const lang = await getLang(ctx.from!.id);
    await ctx.answerCbQuery();
    stateManager.updateUserState(ctx.from!.id, { awaiting: 'parcel_number' });
    await ctx.reply(t(lang, 'parcels.ask_number'));
  });

  bot.action('pc:refresh', async (ctx) => {
    const userId = ctx.from!.id;
    const lang = await getLang(userId);
    await ctx.answerCbQuery('🔄');
    const active = (await getUserParcels(userId)).filter((p) => !p.delivered);
    await refreshParcels(active);
    await showParcels(ctx, lang, true);
  });

  bot.action(/^pc:d:(.+)$/, async (ctx) => {
    const userId = ctx.from!.id;
    const lang = await getLang(userId);
    await deleteParcel(userId, ctx.match[1]);
    await ctx.answerCbQuery(t(lang, 'parcels.deleted'));
    await showParcels(ctx, lang, true);
  });

  bot.action('pc:notify', async (ctx) => {
    const userId = ctx.from!.id;
    const lang = await getLang(userId);
    const prefs = await getPrefs(userId);
    const enabled = !notificationsEnabled(prefs.notify);
    await updatePrefs(userId, { notify: { parcels: enabled } });
    await ctx.answerCbQuery(t(lang, enabled ? 'parcels.notify_enabled' : 'parcels.notify_disabled'));
    await showParcels(ctx, lang, true);
  });
}

/**
 * Periodic job: refresh all undelivered parcels and notify owners about changes.
 */
export async function pollParcels(bot: Telegraf): Promise<void> {
  const active = await getActiveParcels();
  if (active.length === 0) return;

  const changed = await refreshParcels(active);
  for (const { parcel, result } of changed) {
    await notifyOwner(bot, parcel, result);
  }
  console.log(`[Parcels] Checked ${active.length} parcels, ${changed.length} changed`);
}

async function notifyOwner(bot: Telegraf, parcel: Parcel, result: TrackResult): Promise<void> {
  try {
    const prefs = await getPrefs(parcel.userId);
    if (!notificationsEnabled(prefs.notify)) return;
    const lang = await getLang(parcel.userId);
    await bot.telegram.sendMessage(
      parcel.userId,
      `${STATUS_ICONS[result.status]} ${t(lang, 'parcels.update', {
        number: parcel.number,
        carrier: carrierName(lang, parcel),
        status: statusText(lang, result.status, result.details),
      })}`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(`[Parcels] Failed to notify ${parcel.userId}:`, message);
  }
}
