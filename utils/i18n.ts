import fs from 'fs';
import path from 'path';

export type Lang = 'uk' | 'ru';
export const LANGS: Lang[] = ['uk', 'ru'];
export const DEFAULT_LANG: Lang = 'uk';

type LocaleTree = { [key: string]: string | LocaleTree };

const LOCALES_DIR = path.resolve(process.cwd(), 'locales');

function loadLocale(lang: Lang): LocaleTree {
  const file = path.join(LOCALES_DIR, `${lang}.json`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as LocaleTree;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Error: failed to load locale ${file}:`, message);
    process.exit(1);
  }
}

const locales: Record<Lang, LocaleTree> = {
  uk: loadLocale('uk'),
  ru: loadLocale('ru'),
};

function lookup(tree: LocaleTree, key: string): string | LocaleTree | undefined {
  return key.split('.').reduce<string | LocaleTree | undefined>((node, part) => {
    if (node && typeof node === 'object') return node[part];
    return undefined;
  }, tree);
}

export function isLang(value: unknown): value is Lang {
  return value === 'uk' || value === 'ru';
}

/**
 * Translate a key like "weather.result" and substitute {placeholders}.
 * Falls back to the other language, then to the key itself.
 */
export function t(lang: Lang, key: string, params: Record<string, string | number> = {}): string {
  let value = lookup(locales[lang], key);
  if (typeof value !== 'string') value = lookup(locales[DEFAULT_LANG], key);
  if (typeof value !== 'string') value = lookup(locales.ru, key);
  if (typeof value !== 'string') return key;

  return Object.entries(params).reduce(
    (text, [name, val]) => text.split(`{${name}}`).join(String(val)),
    value
  );
}

/** All translations of a key, e.g. to match a button in any language. */
export function allLangs(key: string): string[] {
  return [...new Set(LANGS.map((lang) => t(lang, key)))];
}

/** Keys of a nested object, e.g. keysOf('cities'). */
export function keysOf(key: string): string[] {
  const node = lookup(locales[DEFAULT_LANG], key);
  return node && typeof node === 'object' ? Object.keys(node) : [];
}

/** Locale code for dates, e.g. toLocaleDateString(dateLocale(lang)). */
export function dateLocale(lang: Lang): string {
  return lang === 'uk' ? 'uk-UA' : 'ru-RU';
}
