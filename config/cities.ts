/**
 * Cities shown as weather buttons. `query` is sent to OpenWeather.
 * Display names live in locales/*.json under "cities".
 */
export const CITIES: { id: string; query: string }[] = [
  { id: 'sumy', query: 'Sumy,UA' },
  { id: 'kyiv', query: 'Kyiv,UA' },
  { id: 'kharkiv', query: 'Kharkiv,UA' },
  { id: 'lviv', query: 'Lviv,UA' },
  { id: 'odesa', query: 'Odesa,UA' },
  { id: 'dnipro', query: 'Dnipro,UA' },
  { id: 'chernihiv', query: 'Chernihiv,UA' },
  { id: 'zaporizhzhia', query: 'Zaporizhzhia,UA' },
  { id: 'vinnytsia', query: 'Vinnytsia,UA' },
  { id: 'poltava', query: 'Poltava,UA' },
  { id: 'cherkasy', query: 'Cherkasy,UA' },
  { id: 'ivano_frankivsk', query: 'Ivano-Frankivsk,UA' },
];
