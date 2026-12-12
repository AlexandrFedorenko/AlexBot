import axios from 'axios';
import { BotContext, CurrencyRate, CryptoResponse } from '../types';
import { config } from '../config/env';
import { Lang, t } from '../utils/i18n';

function getCurrencyRate(currencyData: CurrencyRate[], currencyCode: string): string {
  const currency = currencyData.find((item) => item.cc === currencyCode);
  return currency ? currency.rate.toFixed(2) : 'N/A';
}

/**
 * Exchange rates for currencies, precious metals and cryptocurrencies.
 */
export async function handleRates(ctx: BotContext, lang: Lang): Promise<void> {
  await ctx.reply(t(lang, 'rates.generating'));

  try {
    const [currencyResponse, cryptoResponse] = await Promise.all([
      axios.get<CurrencyRate[]>(config.apis.nbu.url, { timeout: 10000 }),
      axios.get<CryptoResponse>(config.apis.coingecko.url, {
        params: { ids: 'bitcoin,ethereum,solana,the-open-network,dogecoin', vs_currencies: 'usd' },
        timeout: 10000,
      }),
    ]);
    const currencyData = currencyResponse.data;
    const crypto = cryptoResponse.data;

    await ctx.reply(
      t(lang, 'rates.result', {
        usd: getCurrencyRate(currencyData, 'USD'),
        eur: getCurrencyRate(currencyData, 'EUR'),
        gbp: getCurrencyRate(currencyData, 'GBP'),
        xau: getCurrencyRate(currencyData, 'XAU'),
        xag: getCurrencyRate(currencyData, 'XAG'),
        xpt: getCurrencyRate(currencyData, 'XPT'),
        btc: crypto?.bitcoin?.usd ?? 'N/A',
        eth: crypto?.ethereum?.usd ?? 'N/A',
        sol: crypto?.solana?.usd ?? 'N/A',
        ton: crypto?.['the-open-network']?.usd ?? 'N/A',
        doge: crypto?.dogecoin?.usd ?? 'N/A',
      })
    );
  } catch (error) {
    const details = error instanceof Error ? error.message : 'Unknown error';
    console.error('Rates error:', details);
    await ctx.reply(t(lang, 'rates.error'));
  }
}
