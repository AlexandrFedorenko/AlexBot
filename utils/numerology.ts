/**
 * Numerology calculations (Pythagorean system).
 */
function digitSum(n: number): number {
  return String(Math.abs(n))
    .split('')
    .reduce((sum, d) => sum + Number(d), 0);
}

export function reduceNumber(n: number, keepMaster = true): number {
  let value = n;
  while (value > 9 && !(keepMaster && (value === 11 || value === 22 || value === 33))) {
    value = digitSum(value);
  }
  return value;
}

export interface BirthDate {
  day: number;
  month: number;
  year: number;
}

/** Parse "DD.MM.YYYY" (also accepts "/", "-" or spaces as separators). */
export function parseBirthDate(text: string, now: Date = new Date()): BirthDate | null {
  const match = text.trim().match(/^(\d{1,2})[.\/\-\s](\d{1,2})[.\/\-\s](\d{4})$/);
  if (!match) return null;
  const [day, month, year] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  const valid =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day && date <= now && year >= 1900;
  return valid ? { day, month, year } : null;
}

export function formatBirthDate(b: BirthDate): string {
  return `${String(b.day).padStart(2, '0')}.${String(b.month).padStart(2, '0')}.${b.year}`;
}

/** Life path number: reduce day, month and year separately, then the sum. */
export function lifePathNumber(b: BirthDate): number {
  return reduceNumber(reduceNumber(b.day) + reduceNumber(b.month) + reduceNumber(b.year));
}

/** Personal day number (1-9) for a given date. */
export function personalDayNumber(b: BirthDate, date: { day: number; month: number; year: number }): number {
  const personalYear = reduceNumber(reduceNumber(b.day) + reduceNumber(b.month) + reduceNumber(date.year), false);
  const personalMonth = reduceNumber(personalYear + date.month, false);
  return reduceNumber(personalMonth + date.day, false);
}

/* ---------- Birthday number, personal year / month ---------- */

/** Birthday number: the day of birth reduced (11 and 22 kept). */
export function birthdayNumber(b: BirthDate): number {
  return reduceNumber(b.day);
}

export function personalYearNumber(b: BirthDate, year: number): number {
  return reduceNumber(reduceNumber(b.day) + reduceNumber(b.month) + reduceNumber(year), false);
}

export function personalMonthNumber(b: BirthDate, date: { month: number; year: number }): number {
  return reduceNumber(personalYearNumber(b, date.year) + date.month, false);
}

/* ---------- Pythagoras square (psychomatrix) ---------- */

export interface PythagorasSquare {
  /** Working numbers used in the calculation */
  working: number[];
  /** counts[d] = how many times digit d (1-9) appears */
  counts: Record<number, number>;
}

/**
 * Classic psychomatrix calculation:
 *  W1 = sum of all digits of the date, W2 = digit sum of W1,
 *  W3 = W1 - 2 × first non-zero digit of the day (for births before 2000),
 *       W1 + 19 (for births from 2000), W4 = digit sum of W3.
 */
export function pythagorasSquare(b: BirthDate): PythagorasSquare {
  const dateDigits = `${String(b.day).padStart(2, '0')}${String(b.month).padStart(2, '0')}${b.year}`;
  const w1 = digitSum(Number(dateDigits));
  const w2 = digitSum(w1);
  let w3: number;
  if (b.year >= 2000) {
    w3 = w1 + 19;
  } else {
    const firstDayDigit = Number(String(b.day).padStart(2, '0').replace(/^0/, '')[0]);
    w3 = w1 - 2 * firstDayDigit;
  }
  const w4 = digitSum(Math.abs(w3));

  const all = `${dateDigits}${w1}${w2}${Math.abs(w3)}${w4}`;
  const counts: Record<number, number> = {};
  for (let d = 1; d <= 9; d++) counts[d] = 0;
  for (const ch of all) {
    const d = Number(ch);
    if (d >= 1 && d <= 9) counts[d]++;
  }
  return { working: [w1, w2, w3, w4], counts };
}

/* ---------- Name numbers ---------- */

const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const RUSSIAN = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ';
const UKRAINIAN = 'АБВГҐДЕЄЖЗИІЇЙКЛМНОПРСТУФХЦЧШЩЬЮЯ';
const VOWELS = new Set('AEIOUYАЕЁИОУЫЭЮЯІЇЄ'.split(''));

function letterValue(letter: string, alphabet: string): number {
  const index = alphabet.indexOf(letter);
  return index === -1 ? 0 : (index % 9) + 1;
}

export interface NameNumbers {
  expression: number;
  soulUrge: number;
  personality: number;
}

/**
 * Expression (all letters), soul urge (vowels) and personality (consonants).
 * Ukrainian letters (Ґ, Є, І, Ї) switch to the Ukrainian alphabet table.
 */
export function nameNumbers(fullName: string): NameNumbers | null {
  const letters = fullName.toUpperCase().replace(/[^A-ZА-ЯЁҐЄІЇ]/g, '').split('');
  if (letters.length < 2) return null;

  const cyrillic = UKRAINIAN.split('').some((l) => 'ҐЄІЇ'.includes(l) && letters.includes(l)) ? UKRAINIAN : RUSSIAN;
  const value = (l: string) => (LATIN.includes(l) ? letterValue(l, LATIN) : letterValue(l, cyrillic));

  const sum = (filter: (l: string) => boolean) => letters.filter(filter).reduce((s, l) => s + value(l), 0);
  const all = sum(() => true);
  const vowels = sum((l) => VOWELS.has(l));
  const consonants = sum((l) => !VOWELS.has(l));
  if (all === 0) return null;

  return {
    expression: reduceNumber(all),
    soulUrge: reduceNumber(vowels || 0),
    personality: reduceNumber(consonants || 0),
  };
}

/* ---------- Money code ---------- */

/**
 * Money code: four digits from the birth date.
 *  1) day digits reduced, 2) month digits reduced, 3) year digits reduced,
 *  4) the sum of the first three reduced. The last digit is the main "money number".
 */
export function moneyCode(b: BirthDate): [number, number, number, number] {
  const day = reduceNumber(b.day, false);
  const month = reduceNumber(b.month, false);
  const year = reduceNumber(b.year, false);
  return [day, month, year, reduceNumber(day + month + year, false)];
}

/* ---------- Compatibility ---------- */

/** Natural groups: numbers within one group understand each other easily. */
const COMPAT_GROUPS = [
  [1, 5, 7],
  [2, 4, 8],
  [3, 6, 9],
];

export type CompatibilityLevel = 'same' | 'high' | 'medium';

export interface Compatibility {
  first: number;
  second: number;
  level: CompatibilityLevel;
  /** Number of the couple (1-9) */
  couple: number;
}

export function compatibility(a: BirthDate, b: BirthDate): Compatibility {
  const first = reduceNumber(lifePathNumber(a), false);
  const second = reduceNumber(lifePathNumber(b), false);
  const group = (n: number) => COMPAT_GROUPS.findIndex((g) => g.includes(n));
  const level: CompatibilityLevel = first === second ? 'same' : group(first) === group(second) ? 'high' : 'medium';
  return { first, second, level, couple: reduceNumber(first + second, false) };
}
