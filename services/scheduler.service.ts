import schedule from 'node-schedule';
import { Telegraf } from 'telegraf';
import { loadUsers } from './users.service';
import { getSettings, resolveBroadcast } from './settings.service';
import { BROADCASTS, BroadcastDefinition } from '../config/broadcasts';
import { config } from '../config/env';
import { getDaysAndMinutesUntilNewYear, getUpcomingNewYear } from '../utils/date.utils';
import { getUsersWithNotify } from './prefs.service';
import { isLang, DEFAULT_LANG } from '../utils/i18n';
import { sendMagneticAlerts } from '../handlers/magnetic';
import { sendSolarEvening } from '../handlers/solar';
import { pollParcels } from '../handlers/parcels';

export interface SendReport {
  sent: number;
  failed: number;
}

/**
 * Replace placeholders in a broadcast text with actual values.
 */
export function renderBroadcastText(text: string, now: Date = new Date()): string {
  return text
    .split('{year}').join(String(getUpcomingNewYear(now)))
    .split('{countdown}').join(getDaysAndMinutesUntilNewYear(now));
}

/**
 * Send a message to a list of Telegram IDs, continuing on individual failures.
 */
export async function sendToUsers(bot: Telegraf, telegramIds: number[], message: string): Promise<SendReport> {
  let sent = 0;
  let failed = 0;

  // Never send the same message twice to one user (duplicates in the database)
  const uniqueIds = [...new Set(telegramIds.map(Number))];

  for (const telegramId of uniqueIds) {
    try {
      await bot.telegram.sendMessage(telegramId, message);
      sent++;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      console.error(`✗ Failed to send to ${telegramId}: ${errorMessage}`);
      failed++;
    }
    // Stay well below Telegram's limit of ~30 messages per second
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  return { sent, failed };
}

/**
 * Run a scheduled broadcast: reads current settings, picks recipients and sends.
 */
export async function runBroadcast(bot: Telegraf, def: BroadcastDefinition): Promise<void> {
  console.log(`[Scheduler] Broadcast "${def.id}" triggered at ${new Date().toISOString()}`);

  try {
    const settings = await getSettings(true);
    const resolved = resolveBroadcast(def, settings);

    if (!resolved.enabled) {
      console.log(`[Scheduler] Broadcast "${def.id}" is disabled, skipping`);
      return;
    }

    let recipients: number[];
    if (resolved.audience === 'testers') {
      recipients = settings.testers;
    } else {
      const users = await loadUsers();
      recipients = users.map((u) => Number(u.telegramId));
    }

    if (recipients.length === 0) {
      console.log(`[Scheduler] Broadcast "${def.id}" has no recipients (${resolved.audience})`);
      return;
    }

    const report = await sendToUsers(bot, recipients, renderBroadcastText(resolved.text));
    console.log(`[Scheduler] Broadcast "${def.id}" completed: ${report.sent} sent, ${report.failed} failed`);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`[Scheduler] Broadcast "${def.id}" failed:`, errorMessage);
  }
}

/**
 * Schedule all broadcasts as yearly recurring jobs, so they fire every year
 * and are not lost if the bot is restarted.
 */
export function initializeScheduledMessages(bot: Telegraf): void {
  BROADCASTS.forEach((def) => {
    const rule = new schedule.RecurrenceRule();
    rule.month = def.month - 1; // node-schedule months are 0-indexed
    rule.date = def.day;
    rule.hour = def.hour;
    rule.minute = def.minute;
    rule.second = 0;
    rule.tz = config.timezone;

    const job = schedule.scheduleJob(rule, () => runBroadcast(bot, def));
    console.log(`[Scheduler] "${def.id}" next run: ${job?.nextInvocation()?.toString() ?? 'n/a'}`);
  });
}

function scheduleDaily(hour: number, minute: number, name: string, task: () => Promise<void>): void {
  const rule = new schedule.RecurrenceRule();
  rule.hour = hour;
  rule.minute = minute;
  rule.second = 0;
  rule.tz = config.timezone;
  schedule.scheduleJob(rule, async () => {
    try {
      await task();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error(`[Scheduler] ${name} failed:`, message);
    }
  });
}

/**
 * Jobs for per-user features: magnetic storm alerts, evening solar forecast, parcel tracking.
 */
export function initializeFeatureJobs(bot: Telegraf): void {
  // 08:30 — warn about magnetic storms today/tomorrow
  scheduleDaily(8, 30, 'Magnetic alerts', async () => {
    const users = await getUsersWithNotify('magnetic');
    await sendMagneticAlerts(
      bot,
      users.map((u) => ({ telegramId: u.telegramId, lang: isLang(u.prefs.lang) ? u.prefs.lang : DEFAULT_LANG }))
    );
  });

  // 20:00 — tomorrow's solar forecast
  scheduleDaily(20, 0, 'Solar evening forecast', async () => {
    const users = await getUsersWithNotify('solar');
    await sendSolarEvening(
      bot,
      users.map((u) => ({
        telegramId: u.telegramId,
        lang: isLang(u.prefs.lang) ? u.prefs.lang : DEFAULT_LANG,
        station: u.prefs.solar,
      }))
    );
  });

  // Every 30 minutes — parcel statuses
  let polling = false;
  schedule.scheduleJob('*/30 * * * *', async () => {
    if (polling) return;
    polling = true;
    try {
      await pollParcels(bot);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.error('[Scheduler] Parcel polling failed:', message);
    } finally {
      polling = false;
    }
  });
}
