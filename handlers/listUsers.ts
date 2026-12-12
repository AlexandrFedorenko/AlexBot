import { Telegraf } from 'telegraf';
import { config } from '../config/env';
import { loadUsers } from '../services/users.service';
import { getLang } from '../services/prefs.service';
import { allLangs, t } from '../utils/i18n';

export function handleListUsers(bot: Telegraf): void {
  bot.hears(allLangs('buttons.list_recipients'), async (ctx) => {
    const lang = await getLang(ctx.from?.id);
    if (ctx.from?.id !== config.bot.adminId) {
      await ctx.reply(t(lang, 'common.no_permission'));
      return;
    }

    const users = await loadUsers();
    if (users.length === 0) {
      await ctx.reply(t(lang, 'admin.empty_recipients'));
      return;
    }

    const userList = users
      .map((user, index) => `${index + 1}. ${user.username} (Telegram ID: ${user.telegramId})`)
      .join('\n');

    // Telegram messages are limited to 4096 characters
    const text = `${t(lang, 'admin.recipients_header')}\n\n${userList}`;
    for (let i = 0; i < text.length; i += 4000) {
      await ctx.reply(text.slice(i, i + 4000));
    }
  });
}
