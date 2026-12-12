import { Telegraf, Markup } from 'telegraf';
import { BotContext, ZodiacSign } from '../types';
import { config } from '../config/env';
import { stateManager } from '../utils/state.manager';
import { mainMenuKeyboard } from '../utils/menu.utils';
import { allLangs, keysOf, Lang, LANGS, t } from '../utils/i18n';
import { allCityButtons, cityQueryFromButton, sendCurrentWeather, sendForecast, showCityMenu } from './weather';
import { handleCocktail } from './cocktail';
import { handleRates } from './rates';
import { getTimeUntilNewYear } from './newyear';
import { handleListUsers } from './listUsers';
import { handleHoroscope } from './horoscope';
import { registerSettingsHandlers, handleSettingsText } from './settings';
import { registerMagneticHandlers } from './magnetic';
import { registerSolarHandlers, handleSolarText, cancelSolarSetup } from './solar';
import { registerMovieHandlers } from './movies';
import { registerNumerologyHandlers, handleNumerologyText } from './numerology';
import { registerHumanDesignHandlers, handleHumanDesignText } from './humandesign';
import { registerStatsHandlers, statsMiddleware } from './stats';
import { saveUser, loadUsers, deleteUser } from '../services/users.service';
import { getLang, getPrefs, updatePrefs } from '../services/prefs.service';

async function showMainMenu(ctx: BotContext, lang: Lang, text?: string): Promise<void> {
  await ctx.reply(text || t(lang, 'start_message'), mainMenuKeyboard(ctx.from!.id, lang));
}

function languageKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🇺🇦 Українська', 'lang:uk'), Markup.button.callback('🇷🇺 Русский', 'lang:ru')],
  ]);
}

/**
 * Register all bot handlers. Order matters: specific handlers first,
 * the generic text handler last.
 */
export function registerBotHandlers(bot: Telegraf): void {
  // Usage statistics for the admin (does not block handling)
  bot.use(statsMiddleware());

  const menuButtons = new Set(keysOf('buttons').flatMap((key) => allLangs(`buttons.${key}`)));
  const exitButtons = [...allLangs('buttons.back_to_main'), ...allLangs('buttons.main_menu'), ...allLangs('buttons.cancel')];

  /**
   * When a feature waits for typed input (city, birth date, broadcast text),
   * route the text there first, so it is not mistaken for a menu button (e.g. a city name).
   */
  bot.on('text', async (ctx, next) => {
    const state = stateManager.getUserState(ctx.from.id);
    const text = ctx.message.text;
    if ((!state.awaiting && !state.editBroadcastId) || exitButtons.includes(text) || text.startsWith('/')) {
      return next();
    }
    // Pressing another menu button cancels the pending input
    if (menuButtons.has(text)) {
      stateManager.updateUserState(ctx.from.id, { awaiting: undefined, editBroadcastId: undefined });
      return next();
    }
    if (await handleSettingsText(ctx)) return;
    if (await handleSolarText(ctx, text)) return;
    if (await handleNumerologyText(ctx, text)) return;
    if (await handleHumanDesignText(ctx, text)) return;
    return next();
  });

  // Admin features
  handleListUsers(bot);
  registerSettingsHandlers(bot);
  registerStatsHandlers(bot);

  // Feature modules
  registerMagneticHandlers(bot);
  registerSolarHandlers(bot);
  registerMovieHandlers(bot);
  registerNumerologyHandlers(bot);
  registerHumanDesignHandlers(bot);

  /**
   * /start: register the user and show the menu (language picker for new users)
   */
  bot.start(async (ctx) => {
    const userId = ctx.from.id;
    const username = ctx.from.username ? `@${ctx.from.username}` : ctx.from.first_name || 'noname';
    console.log(`User ${username} (${userId}) started the bot.`);

    try {
      const users = await loadUsers();
      if (!users.some((u) => Number(u.telegramId) === userId)) {
        await saveUser({ telegramId: userId, username, createdAt: new Date().toISOString() });
        console.log(`User ${username} added to Firestore.`);
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      console.error('Error when validating/adding a user in Firestore:', errorMessage);
    }

    stateManager.resetUserState(userId);
    const prefs = await getPrefs(userId);
    const lang = await getLang(userId);
    await showMainMenu(ctx, lang);
    if (!prefs.lang) {
      await ctx.reply(t(lang, 'language.choose'), languageKeyboard());
    }
  });

  /**
   * Language
   */
  bot.hears(allLangs('buttons.language'), async (ctx) => {
    await ctx.reply(t(await getLang(ctx.from.id), 'language.choose'), languageKeyboard());
  });

  bot.action(/^lang:(uk|ru)$/, async (ctx) => {
    const lang = ctx.match[1] as Lang;
    if (!LANGS.includes(lang)) return;
    await updatePrefs(ctx.from!.id, { lang });
    await ctx.answerCbQuery();
    await ctx.editMessageText(t(lang, 'language.changed')).catch(() => undefined);
    await showMainMenu(ctx, lang);
  });

  /**
   * Back / main menu / cancel
   */
  bot.hears(exitButtons, async (ctx) => {
    stateManager.resetUserState(ctx.from.id);
    cancelSolarSetup(ctx.from.id);
    await showMainMenu(ctx, await getLang(ctx.from.id));
  });

  /**
   * New Year countdown
   */
  bot.hears(allLangs('buttons.new_year'), async (ctx) => {
    await ctx.reply(getTimeUntilNewYear(await getLang(ctx.from.id)));
  });

  /**
   * Weather
   */
  bot.hears(allLangs('buttons.weather'), async (ctx) => {
    stateManager.updateUserState(ctx.from.id, { weatherState: 'today', previousWeatherState: 'today' });
    await showCityMenu(ctx, await getLang(ctx.from.id));
  });

  bot.hears(allLangs('buttons.weather_3days'), async (ctx) => {
    stateManager.updateUserState(ctx.from.id, { weatherState: 'forecast', previousWeatherState: 'forecast' });
    await showCityMenu(ctx, await getLang(ctx.from.id));
  });

  bot.hears(allLangs('buttons.manual_city'), async (ctx) => {
    stateManager.updateUserState(ctx.from.id, { weatherState: 'manual_input' });
    await ctx.reply(t(await getLang(ctx.from.id), 'weather.manual_prompt'));
  });

  bot.hears(allCityButtons(), async (ctx) => {
    const lang = await getLang(ctx.from.id);
    const query = cityQueryFromButton(ctx.message.text) || ctx.message.text;
    const state = stateManager.getUserState(ctx.from.id);
    if (state.weatherState === 'forecast') {
      await sendForecast(ctx, lang, query);
    } else {
      await sendCurrentWeather(ctx, lang, query);
    }
  });

  /**
   * Cocktail and rates
   */
  bot.hears(allLangs('buttons.cocktail'), async (ctx) => {
    await handleCocktail(ctx, await getLang(ctx.from.id));
  });

  bot.hears(allLangs('buttons.rates'), async (ctx) => {
    await handleRates(ctx, await getLang(ctx.from.id));
  });

  /**
   * Horoscope
   */
  const signs = keysOf('zodiac_buttons') as ZodiacSign[];

  bot.hears(allLangs('buttons.horoscope'), async (ctx) => {
    const lang = await getLang(ctx.from.id);
    stateManager.updateUserState(ctx.from.id, { horoscopeMenu: true });
    const names = signs.map((s) => t(lang, `zodiac_buttons.${s}`));
    const rows: string[][] = [];
    for (let i = 0; i < names.length; i += 2) rows.push(names.slice(i, i + 2));
    rows.push([t(lang, 'buttons.back_to_main')]);
    await ctx.reply(t(lang, 'horoscope.prompt'), Markup.keyboard(rows).resize());
  });

  bot.hears(
    signs.flatMap((s) => allLangs(`zodiac_buttons.${s}`)),
    async (ctx) => {
      const lang = await getLang(ctx.from.id);
      if (!stateManager.getUserState(ctx.from.id).horoscopeMenu) {
        await ctx.reply(t(lang, 'horoscope.use_button'));
        return;
      }
      const sign = signs.find((s) => allLangs(`zodiac_buttons.${s}`).includes(ctx.message.text));
      if (sign) {
        await handleHoroscope(ctx, lang, sign);
        stateManager.updateUserState(ctx.from.id, { horoscopeMenu: false });
        await showMainMenu(ctx, lang, '⬇️');
      }
    }
  );

  /**
   * Remove user (admin)
   */
  bot.hears(allLangs('buttons.remove_user'), async (ctx) => {
    const lang = await getLang(ctx.from.id);
    if (ctx.from.id !== config.bot.adminId) {
      await ctx.reply(t(lang, 'common.no_permission'));
      return;
    }
    stateManager.updateUserState(ctx.from.id, { removeUserState: true });
    await ctx.reply(t(lang, 'admin.remove_prompt'));
  });

  /**
   * Free text: routed to whichever feature is waiting for input
   */
  bot.on('text', async (ctx) => {
    const userId = ctx.from.id;
    const text = ctx.message.text;

    const state = stateManager.getUserState(userId);
    const lang = await getLang(userId);

    if (state.removeUserState && userId === config.bot.adminId) {
      stateManager.updateUserState(userId, { removeUserState: false });
      await removeUser(ctx, lang, text);
      return;
    }

    if (state.weatherState === 'manual_input') {
      if (state.previousWeatherState === 'forecast') {
        await sendForecast(ctx, lang, text);
      } else {
        await sendCurrentWeather(ctx, lang, text);
      }
    }
  });
}

async function removeUser(ctx: BotContext, lang: Lang, input: string): Promise<void> {
  const usernameToRemove = input.trim().toLowerCase();
  try {
    const users = await loadUsers();
    const userFound = users.find((u) => String(u.username).toLowerCase() === usernameToRemove);
    if (!userFound) {
      await ctx.reply(t(lang, 'admin.remove_not_found'));
    } else if (!userFound.docId) {
      await ctx.reply(t(lang, 'admin.remove_no_doc'));
    } else {
      await deleteUser(userFound.docId);
      await ctx.reply(t(lang, 'admin.remove_done', { username: userFound.username }));
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
    console.error('Error when deleting a user from Firestore:', errorMessage);
    await ctx.reply(t(lang, 'admin.remove_error'));
  }
}
