import { Markup } from 'telegraf';
import { config } from '../config/env';
import { Lang, t } from './i18n';

/**
 * Main menu buttons based on user role and language
 */
export function getMainMenuButtons(userId: number, lang: Lang): string[][] {
  const b = (key: string) => t(lang, `buttons.${key}`);
  const buttons: string[][] = [
    [b('weather'), b('weather_3days')],
    [b('solar'), b('magnetic')],
    [b('horoscope'), b('numerology')],
    [b('human_design'), b('movies')],
    [b('rates'), b('cocktail')],
    [b('new_year'), b('language')],
  ];

  if (userId === config.bot.adminId) {
    buttons.push([b('remove_user'), b('list_recipients')], [b('settings'), b('test_broadcast')], [b('stats')]);
  }

  return buttons;
}

export function mainMenuKeyboard(userId: number, lang: Lang) {
  return Markup.keyboard(getMainMenuButtons(userId, lang)).resize();
}
