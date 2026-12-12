import axios from 'axios';
import { translate } from '@vitalets/google-translate-api';
import { BotContext } from '../types';
import { Lang, t } from '../utils/i18n';

interface CocktailResponse {
  drinks: Array<{
    strDrink: string;
    strDrinkThumb: string;
    strInstructions: string;
    strIngredient1?: string;
    strIngredient2?: string;
    strIngredient3?: string;
    strIngredient4?: string;
    strIngredient5?: string;
    strIngredient6?: string;
    strIngredient7?: string;
    strIngredient8?: string;
    strIngredient9?: string;
    strIngredient10?: string;
    strIngredient11?: string;
    strIngredient12?: string;
    strIngredient13?: string;
    strIngredient14?: string;
    strIngredient15?: string;
    strMeasure1?: string;
    strMeasure2?: string;
    strMeasure3?: string;
    strMeasure4?: string;
    strMeasure5?: string;
    strMeasure6?: string;
    strMeasure7?: string;
    strMeasure8?: string;
    strMeasure9?: string;
    strMeasure10?: string;
    strMeasure11?: string;
    strMeasure12?: string;
    strMeasure13?: string;
    strMeasure14?: string;
    strMeasure15?: string;
  }>;
}

/**
 * Fetches a random cocktail recipe from TheCocktailDB API
 */
async function fetchCocktail(): Promise<{ name: string; imageUrl: string; ingredients: string[]; instructions: string }> {
  try {
    const response = await axios.get<CocktailResponse>('https://www.thecocktaildb.com/api/json/v1/1/random.php');
    const cocktail = response.data.drinks[0];
    
    // Build ingredients list
    const ingredients: string[] = [];
    for (let i = 1; i <= 15; i++) {
      const ingredient = cocktail[`strIngredient${i}` as keyof typeof cocktail] as string;
      const measure = cocktail[`strMeasure${i}` as keyof typeof cocktail] as string;
      if (ingredient && ingredient.trim()) {
        const ingredientLine = measure ? `${measure.trim()} ${ingredient.trim()}` : ingredient.trim();
        ingredients.push(ingredientLine);
      }
    }
    
    return {
      name: cocktail.strDrink,
      imageUrl: cocktail.strDrinkThumb,
      ingredients,
      instructions: cocktail.strInstructions,
    };
  } catch (error) {
    console.error('Error fetching cocktail:', error);
    throw new Error('Failed to fetch cocktail recipe');
  }
}

/**
 * Processes a request for a random cocktail recipe with image.
 */
export async function handleCocktail(ctx: BotContext, lang: Lang): Promise<void> {
  await ctx.reply(t(lang, 'cocktail.generating'));

  try {
    const cocktail = await fetchCocktail();

    // Translate only the dynamic parts; headings come from the locale
    const source = `${cocktail.ingredients.join('\n')}\n@@@\n${cocktail.instructions}`;
    const { text } = await translate(source, { to: lang });
    const [ingredientsText, instructionsText] = text.split('@@@').map((part) => part.trim());

    const ingredientsList = (ingredientsText || cocktail.ingredients.join('\n'))
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => `• ${line.trim()}`)
      .join('\n');

    let caption =
      `🍹 ${cocktail.name}\n\n${t(lang, 'cocktail.ingredients')}\n${ingredientsList}\n\n` +
      `${t(lang, 'cocktail.instructions')}\n${instructionsText || cocktail.instructions}`;
    // Telegram photo captions are limited to 1024 characters
    if (caption.length > 1024) caption = `${caption.slice(0, 1020)}...`;

    await ctx.replyWithPhoto(cocktail.imageUrl, { caption });
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error in obtaining a cocktail recipe:', errorMsg);
    await ctx.reply(t(lang, 'cocktail.error'));
  }
}
