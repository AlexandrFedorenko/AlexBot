import { Markup, Telegraf } from 'telegraf';
import { BotContext } from '../types';
import { getLang } from '../services/prefs.service';
import { isTmdbConfigured, MOVIE_GENRES, suggest } from '../services/tmdb.service';
import { allLangs, Lang, t } from '../utils/i18n';

const CATEGORIES = ['trending_movies', 'trending_tv', ...Object.keys(MOVIE_GENRES)];

function categoriesKeyboard(lang: Lang) {
  const rows = [];
  for (let i = 0; i < CATEGORIES.length; i += 2) {
    rows.push(CATEGORIES.slice(i, i + 2).map((c) => Markup.button.callback(t(lang, `movies.${c}`), `mv:g:${c}`)));
  }
  return Markup.inlineKeyboard(rows);
}

export async function showMovieMenu(ctx: BotContext, lang: Lang): Promise<void> {
  if (!isTmdbConfigured()) {
    await ctx.reply(t(lang, 'common.feature_disabled'));
    return;
  }
  await ctx.reply(t(lang, 'movies.choose'), categoriesKeyboard(lang));
}

async function sendSuggestion(ctx: BotContext, lang: Lang, category: string): Promise<void> {
  try {
    const item = await suggest(ctx.from!.id, category, lang);
    if (!item) {
      await ctx.reply(t(lang, 'movies.error'));
      return;
    }

    let caption = t(lang, 'movies.caption', {
      title: item.title,
      year: item.year,
      rating: item.rating,
      overview: item.overview || t(lang, 'movies.no_overview'),
    });
    caption += `\n\n${t(lang, 'movies.source')}`;
    if (caption.length > 1024) caption = `${caption.slice(0, 1020)}...`;

    const keyboard = Markup.inlineKeyboard([
      [
        Markup.button.callback(t(lang, 'movies.more'), `mv:g:${category}`),
        Markup.button.callback(t(lang, 'movies.genres_back'), 'mv:menu'),
      ],
    ]);

    if (item.posterUrl) {
      await ctx.replyWithPhoto(item.posterUrl, { caption, ...keyboard });
    } else {
      await ctx.reply(caption, keyboard);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('TMDB error:', message);
    await ctx.reply(t(lang, 'movies.error'));
  }
}

export function registerMovieHandlers(bot: Telegraf): void {
  bot.hears(allLangs('buttons.movies'), async (ctx) => {
    await showMovieMenu(ctx, await getLang(ctx.from.id));
  });

  bot.action('mv:menu', async (ctx) => {
    await ctx.answerCbQuery();
    await showMovieMenu(ctx, await getLang(ctx.from!.id));
  });

  bot.action(/^mv:g:(\w+)$/, async (ctx) => {
    const lang = await getLang(ctx.from!.id);
    const category = ctx.match[1];
    if (!CATEGORIES.includes(category)) {
      await ctx.answerCbQuery();
      return;
    }
    await ctx.answerCbQuery(t(lang, 'movies.loading'));
    if (!isTmdbConfigured()) {
      await ctx.reply(t(lang, 'common.feature_disabled'));
      return;
    }
    await sendSuggestion(ctx, lang, category);
  });
}
