import { BroadcastAudience } from '../types';

/**
 * Definition of a yearly scheduled broadcast.
 *
 * Texts may contain placeholders:
 *  - {year}      — the New Year being celebrated (next year in December, current year in January)
 *  - {countdown} — "X днів, Y хвилин" until New Year
 *
 * Admin can override the text, audience and enabled flag from the
 * "⚙️ Настройки" menu; overrides are stored in Firestore.
 */
export interface BroadcastDefinition {
  id: string;
  /** Short label for buttons */
  label: string;
  emoji: string;
  /** 1-12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  defaultText: string;
  defaultAudience: BroadcastAudience;
}

export const BROADCASTS: BroadcastDefinition[] = [
  {
    id: 'dec01',
    label: '1 декабря',
    emoji: '🎄',
    month: 12,
    day: 1,
    hour: 14,
    minute: 0,
    defaultText: 'До Нового року залишилось - {countdown} 🎄',
    defaultAudience: 'all',
  },
  {
    id: 'dec24',
    label: '24 декабря',
    emoji: '🧪',
    month: 12,
    day: 24,
    hour: 21,
    minute: 55,
    defaultText: 'Тест: Привіт! Нагадуємо, що скоро Новий рік. Готуйтеся до свят! 😉🎆🎄',
    defaultAudience: 'testers',
  },
  {
    id: 'dec25',
    label: 'Рождество',
    emoji: '🎁',
    month: 12,
    day: 25,
    hour: 10,
    minute: 0,
    defaultText:
      "🎄✨ З Різдвом Христовим! ✨🎄 Нехай це світле свято принесе у ваш дім радість, затишок і любов. ❤️ Бажаємо вам міцного здоров'я, душевного спокою та Божої благодаті. 🌟 Нехай у ваших серцях панує віра, надія та любов. 🎁 Мирного неба над головою та щасливих свят! 🕊️🎶",
    defaultAudience: 'all',
  },
  {
    id: 'dec28',
    label: '28 декабря',
    emoji: '🔔',
    month: 12,
    day: 28,
    hour: 12,
    minute: 0,
    defaultText: 'Привіт! Нагадуємо, що скоро Новий рік. Готуйтеся до свят! 😉🎆🎄',
    defaultAudience: 'all',
  },
  {
    id: 'jan01',
    label: 'Новый год',
    emoji: '🎆',
    month: 1,
    day: 1,
    hour: 0,
    minute: 0,
    defaultText:
      "🎆✨ З Новим Роком! ✨🎆 Нехай {year} рік стане роком щастя, здоров'я та здійснення всіх заповітних мрій! 🥂 Бажаємо вам яскравих моментів, теплих зустрічей, невичерпної енергії для нових звершень та мирного неба над головою. 🌟 Зі святом! 🎄🎁😉",
    defaultAudience: 'all',
  },
];

export function getBroadcastDefinition(id: string): BroadcastDefinition | undefined {
  return BROADCASTS.find((b) => b.id === id);
}

export function formatBroadcastTime(def: BroadcastDefinition): string {
  const hh = String(def.hour).padStart(2, '0');
  const mm = String(def.minute).padStart(2, '0');
  return `${def.label}, ${hh}:${mm}`;
}
