import { translate } from '@vitalets/google-translate-api';
import { BotContext, ZodiacSign } from '../types';
import { getHoroscope } from '../services/horoscope.service';
import { Lang, t } from '../utils/i18n';

/**
 * Daily horoscope for a zodiac sign, in the user's language.
 */
export async function handleHoroscope(ctx: BotContext, lang: Lang, sign: ZodiacSign): Promise<void> {
  const horoscope = await getHoroscope(sign);
  if (!horoscope) {
    await ctx.reply(t(lang, 'horoscope.unavailable'));
    return;
  }

  let text = horoscope.text;
  if (horoscope.lang !== lang) {
    try {
      text = (await translate(text, { from: horoscope.lang, to: lang })).text;
    } catch (error) {
      // Show the original text rather than nothing
      console.error('Horoscope translation failed:', error instanceof Error ? error.message : error);
    }
  }

  const signName = t(lang, `zodiac_buttons.${sign}`);
  await ctx.reply(`${t(lang, 'horoscope.title', { sign: signName })}\n\n🔮 ${text}`);
}
