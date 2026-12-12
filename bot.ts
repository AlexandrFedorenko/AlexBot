import { Telegraf } from 'telegraf';
import { config } from './config/env';
import { registerBotHandlers } from './handlers/bot.handlers';
import { getLang } from './services/prefs.service';
import { t } from './utils/i18n';
import { initializeScheduledMessages, initializeFeatureJobs } from './services/scheduler.service';

/**
 * Initialize and start the bot
 */
async function startBot(): Promise<void> {
  // Initialize bot
  const bot = new Telegraf(config.bot.token);

  // Register all handlers
  registerBotHandlers(bot);

  // Global error handler: log and keep the bot running instead of crashing
  bot.catch(async (err, ctx) => {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error(`[${new Date().toISOString()}] ❌ Error while handling update ${ctx.updateType}:`, errorMessage);
    try {
      await ctx.reply(t(await getLang(ctx.from?.id), 'common.generic_error'));
    } catch {
      // ignore: chat may be unavailable
    }
  });

  // Initialize scheduled messages
  initializeScheduledMessages(bot);
  initializeFeatureJobs(bot);

  // Start bot
  try {
    await bot.launch();
    console.log(`[${new Date().toISOString()}] 🚀 Bot launched in POLLING mode`);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    console.error(`[${new Date().toISOString()}] ❌ Failed to launch bot:`, errorMessage);
    process.exit(1);
  }

  // Graceful stop
  process.once('SIGINT', () => bot.stop('SIGINT'));
  process.once('SIGTERM', () => bot.stop('SIGTERM'));
}

// Start the bot
startBot().catch((error) => {
  const errorMessage = error instanceof Error ? error.message : 'Unknown error';
  console.error('Fatal error:', errorMessage);
  process.exit(1);
});
