import { Lang, t } from '../utils/i18n';

/**
 * Time until New Year as a localized message.
 */
export function getTimeUntilNewYear(lang: Lang): string {
  const now = new Date();
  const nextYear = new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0);
  const diff = nextYear.getTime() - now.getTime();

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);

  return t(lang, 'new_year.time_left', { days, hours, minutes });
}
