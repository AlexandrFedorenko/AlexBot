import axios, { AxiosError } from 'axios';
import { translate } from '@vitalets/google-translate-api';
import { BotContext, ZodiacSign, HoroscopeResponse } from '../types';
import { config } from '../config/env';
import { Lang, t } from '../utils/i18n';

/**
 * Daily horoscope for a zodiac sign, translated into the user's language.
 */
export async function handleHoroscope(ctx: BotContext, lang: Lang, sign: ZodiacSign): Promise<void> {
  try {
    const response = await axios.request<HoroscopeResponse>({
      method: 'GET',
      url: config.apis.horoscope.url,
      params: { sign, day: 'today' },
      headers: {
        'x-rapidapi-key': config.apis.horoscope.key,
        'x-rapidapi-host': config.apis.horoscope.host,
      },
      timeout: 15000,
    });

    const horoscopeData = response.data?.data?.horoscope_data;
    if (!horoscopeData) {
      console.warn(`⚠️ Horoscope API returned no data for: ${sign}`);
      await ctx.reply(t(lang, 'horoscope.unavailable'));
      return;
    }

    const { text: translated } = await translate(horoscopeData, { to: lang });
    const signName = t(lang, `zodiac_buttons.${sign}`);
    await ctx.reply(`${t(lang, 'horoscope.title', { sign: signName })}\n\n🔮 ${translated}`);
  } catch (error) {
    const axiosError = error as AxiosError<{ message?: string }>;
    console.error('❌ Horoscope error:', axiosError.response?.data || axiosError.message);

    const apiMessage = axiosError.response?.data?.message;
    if (typeof apiMessage === 'string' && apiMessage.includes('exceeded the MONTHLY quota')) {
      await ctx.reply(t(lang, 'horoscope.quota'));
    } else {
      await ctx.reply(t(lang, 'horoscope.error'));
    }
  }
}
