import * as Astronomy from 'astronomy-engine';

/**
 * Human Design chart calculation.
 *
 * Positions are geocentric tropical longitudes (true ecliptic of date), calculated locally
 * with astronomy-engine, so no external API is needed. The "design" moment is when the Sun
 * was 88° of arc earlier than at birth (about three months before).
 */

export type Planet =
  | 'sun'
  | 'earth'
  | 'moon'
  | 'north_node'
  | 'south_node'
  | 'mercury'
  | 'venus'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'
  | 'pluto';

export const PLANETS: Planet[] = [
  'sun',
  'earth',
  'north_node',
  'south_node',
  'moon',
  'mercury',
  'venus',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
];

export type Center = 'head' | 'ajna' | 'throat' | 'g' | 'heart' | 'spleen' | 'solar_plexus' | 'sacral' | 'root';

export const CENTERS: Center[] = ['head', 'ajna', 'throat', 'g', 'heart', 'spleen', 'solar_plexus', 'sacral', 'root'];

export type HdType = 'manifestor' | 'generator' | 'manifesting_generator' | 'projector' | 'reflector';

export type Authority =
  | 'emotional'
  | 'sacral'
  | 'splenic'
  | 'ego_manifested'
  | 'ego_projected'
  | 'self_projected'
  | 'mental'
  | 'lunar';

export type Definition = 'none' | 'single' | 'split' | 'triple_split' | 'quadruple_split';

export interface Activation {
  planet: Planet;
  longitude: number;
  gate: number;
  line: number;
}

export interface HdChart {
  personality: Activation[];
  design: Activation[];
  designDate: Date;
  gates: number[];
  channels: [number, number][];
  definedCenters: Center[];
  type: HdType;
  authority: Authority;
  profile: string;
  definition: Definition;
  /** Personality Sun, personality Earth, design Sun, design Earth */
  cross: [number, number, number, number];
  angle: 'right' | 'juxtaposition' | 'left';
}

/** Gate order around the wheel, starting with gate 41 at 302° (2° Aquarius). */
const WHEEL = [
  41, 19, 13, 49, 30, 55, 37, 63, 22, 36, 25, 17, 21, 51, 42, 3, 27, 24, 2, 23, 8, 20, 16, 35, 45, 12, 15, 52, 39, 53, 62,
  56, 31, 33, 7, 4, 29, 59, 40, 64, 47, 6, 46, 18, 48, 57, 32, 50, 28, 44, 1, 43, 14, 34, 9, 5, 26, 11, 10, 58, 38, 54,
  61, 60,
];
const WHEEL_START = 302;
const GATE_SIZE = 360 / 64;
const LINE_SIZE = GATE_SIZE / 6;

export const GATE_CENTER: Record<number, Center> = {};
const CENTER_GATES: Record<Center, number[]> = {
  head: [64, 61, 63],
  ajna: [47, 24, 4, 17, 43, 11],
  throat: [62, 23, 56, 35, 12, 45, 33, 8, 31, 20, 16],
  g: [7, 1, 13, 25, 46, 2, 15, 10],
  heart: [21, 40, 26, 51],
  spleen: [48, 57, 44, 50, 32, 28, 18],
  solar_plexus: [36, 22, 37, 6, 49, 55, 30],
  sacral: [34, 5, 14, 29, 59, 9, 3, 42, 27],
  root: [53, 60, 52, 19, 39, 41, 58, 38, 54],
};
for (const center of CENTERS) for (const gate of CENTER_GATES[center]) GATE_CENTER[gate] = center;

/** The 36 channels, each a pair of gates. */
export const CHANNELS: [number, number][] = [
  [1, 8], [2, 14], [3, 60], [4, 63], [5, 15], [6, 59], [7, 31], [9, 52], [10, 20], [10, 34], [10, 57], [11, 56],
  [12, 22], [13, 33], [16, 48], [17, 62], [18, 58], [19, 49], [20, 34], [20, 57], [21, 45], [23, 43], [24, 61],
  [25, 51], [26, 44], [27, 50], [28, 38], [29, 46], [30, 41], [32, 54], [34, 57], [35, 36], [37, 40], [39, 55],
  [42, 53], [47, 64],
];

const MOTORS: Center[] = ['sacral', 'solar_plexus', 'heart', 'root'];

const norm = (deg: number) => ((deg % 360) + 360) % 360;

export function gateAndLine(longitude: number): { gate: number; line: number } {
  const offset = norm(longitude - WHEEL_START);
  const index = Math.floor(offset / GATE_SIZE);
  const line = Math.floor((offset - index * GATE_SIZE) / LINE_SIZE) + 1;
  return { gate: WHEEL[index], line: Math.min(line, 6) };
}

/** True lunar node (Meeus, chapter 47, main periodic terms). */
function trueNodeLongitude(time: Astronomy.AstroTime): number {
  const T = time.tt / 36525;
  const rad = Math.PI / 180;
  const D = norm(297.8501921 + 445267.1114034 * T - 0.0018819 * T * T) * rad;
  const M = norm(357.5291092 + 35999.0502909 * T - 0.0001536 * T * T) * rad;
  const Mm = norm(134.9633964 + 477198.8675055 * T + 0.0087414 * T * T) * rad;
  const F = norm(93.272095 + 483202.0175233 * T - 0.0036539 * T * T) * rad;
  const mean = 125.0445479 - 1934.1362891 * T + 0.0020754 * T * T;
  const correction =
    -1.4979 * Math.sin(2 * (D - F)) -
    0.15 * Math.sin(M) -
    0.1226 * Math.sin(2 * D) +
    0.1176 * Math.sin(2 * F) -
    0.0801 * Math.sin(2 * (Mm - F));
  return norm(mean + correction);
}

const BODIES: Partial<Record<Planet, Astronomy.Body>> = {
  moon: Astronomy.Body.Moon,
  mercury: Astronomy.Body.Mercury,
  venus: Astronomy.Body.Venus,
  mars: Astronomy.Body.Mars,
  jupiter: Astronomy.Body.Jupiter,
  saturn: Astronomy.Body.Saturn,
  uranus: Astronomy.Body.Uranus,
  neptune: Astronomy.Body.Neptune,
  pluto: Astronomy.Body.Pluto,
};

function longitudes(time: Astronomy.AstroTime): Record<Planet, number> {
  const sun = Astronomy.SunPosition(time).elon;
  const node = trueNodeLongitude(time);
  const result = { sun, earth: norm(sun + 180), north_node: node, south_node: norm(node + 180) } as Record<Planet, number>;
  for (const [planet, body] of Object.entries(BODIES) as [Planet, Astronomy.Body][]) {
    result[planet] = Astronomy.Ecliptic(Astronomy.GeoVector(body, time, true)).elon;
  }
  return result;
}

function activations(time: Astronomy.AstroTime): Activation[] {
  const lon = longitudes(time);
  return PLANETS.map((planet) => ({ planet, longitude: lon[planet], ...gateAndLine(lon[planet]) }));
}

/** Groups of defined centers connected by channels. */
function components(centers: Center[], channels: [number, number][]): Center[][] {
  const parent = new Map<Center, Center>(centers.map((c) => [c, c]));
  const find = (c: Center): Center => (parent.get(c) === c ? c : find(parent.get(c)!));
  for (const [a, b] of channels) parent.set(find(GATE_CENTER[a]), find(GATE_CENTER[b]));
  const groups = new Map<Center, Center[]>();
  for (const c of centers) groups.set(find(c), [...(groups.get(find(c)) || []), c]);
  return [...groups.values()];
}

function connected(from: Center, to: Center, channels: [number, number][]): boolean {
  const seen = new Set<Center>([from]);
  const queue = [from];
  while (queue.length) {
    const current = queue.shift()!;
    if (current === to) return true;
    for (const [a, b] of channels) {
      const ca = GATE_CENTER[a];
      const cb = GATE_CENTER[b];
      const next = ca === current ? cb : cb === current ? ca : null;
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return false;
}

/**
 * Converts a local birth time in an IANA time zone to UTC, using historical offsets.
 */
export function localToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  const offsetAt = (ms: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
      })
        .formatToParts(new Date(ms))
        .map((p) => [p.type, p.value])
    );
    const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    return local - ms;
  };
  let utc = asUtc - offsetAt(asUtc);
  utc = asUtc - offsetAt(utc);
  return new Date(utc);
}

export function calculateChart(birthUtc: Date): HdChart {
  const birth = Astronomy.MakeTime(birthUtc);
  const personality = activations(birth);

  const designSun = norm(personality[0].longitude - 88);
  const designTime = Astronomy.SearchSunLongitude(designSun, birth.AddDays(-96), 10);
  if (!designTime) throw new Error('Design date not found');
  const design = activations(designTime);

  const gates = [...new Set([...personality, ...design].map((a) => a.gate))].sort((a, b) => a - b);
  const gateSet = new Set(gates);
  const channels = CHANNELS.filter(([a, b]) => gateSet.has(a) && gateSet.has(b));
  const definedSet = new Set<Center>(channels.flatMap(([a, b]) => [GATE_CENTER[a], GATE_CENTER[b]]));
  const definedCenters = CENTERS.filter((c) => definedSet.has(c));

  const motorToThroat = MOTORS.some((m) => definedSet.has(m) && connected(m, 'throat', channels));
  let type: HdType;
  if (!definedCenters.length) type = 'reflector';
  else if (definedSet.has('sacral')) type = motorToThroat ? 'manifesting_generator' : 'generator';
  else type = motorToThroat ? 'manifestor' : 'projector';

  let authority: Authority;
  if (type === 'reflector') authority = 'lunar';
  else if (definedSet.has('solar_plexus')) authority = 'emotional';
  else if (definedSet.has('sacral')) authority = 'sacral';
  else if (definedSet.has('spleen')) authority = 'splenic';
  else if (definedSet.has('heart')) authority = connected('heart', 'throat', channels) ? 'ego_manifested' : 'ego_projected';
  else if (definedSet.has('g') && connected('g', 'throat', channels)) authority = 'self_projected';
  else authority = 'mental';

  const groups = components(definedCenters, channels).length;
  const definition: Definition = (['none', 'single', 'split', 'triple_split', 'quadruple_split'] as Definition[])[
    Math.min(groups, 4)
  ];

  const pLine = personality[0].line;
  const dLine = design[0].line;
  const angle = pLine === 4 && dLine === 1 ? 'juxtaposition' : pLine >= 5 ? 'left' : 'right';

  return {
    personality,
    design,
    designDate: designTime.date,
    gates,
    channels,
    definedCenters,
    type,
    authority,
    profile: `${pLine}/${dLine}`,
    definition,
    cross: [personality[0].gate, personality[1].gate, design[0].gate, design[1].gate],
    angle,
  };
}
