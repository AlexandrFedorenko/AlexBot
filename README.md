# AlexBot

A Telegram bot for everyday life in Ukraine: weather, solar panel production forecasts, magnetic storm alerts, exchange rates, Human Design charts, holiday greetings and a few fun extras. The interface is available in **Ukrainian** and **Russian**, and every user picks their own language, settings and notifications.

Built with TypeScript, [Telegraf](https://telegraf.js.org/) and Firebase Firestore.

---

## Features

| Feature | What it does | Data source |
|---|---|---|
| 🌤 Weather | Current weather and a 3-day forecast for popular cities or any city typed by hand | [OpenWeather](https://openweathermap.org/api) |
| ☀️ Solar | Per-user PV station (location, kWp, tilt, orientation): sunrise/sunset, sun hours, cloud cover, estimated kWh and the best production hours for today and tomorrow. Optional evening forecast for tomorrow | [Open-Meteo](https://open-meteo.com/) |
| 🧲 Magnetic storms | 3-day Kp-index forecast with storm hours. Optional morning alert when a storm is expected | [NOAA SWPC](https://www.swpc.noaa.gov/) |
| 💱 Rates | NBU exchange rates, precious metals and popular cryptocurrencies | [NBU](https://bank.gov.ua/), [CoinGecko](https://www.coingecko.com/) |
| 🎬 What to watch | Random well-rated movie by genre or a trending movie/series, with poster and description | [TMDB](https://www.themoviedb.org/) |
| 🔮 Horoscope | Daily horoscope by zodiac sign, translated to the user's language | [ignio.com](https://ignio.com/) XML export (free, no key); RapidAPI as an optional fallback |
| 🔢 Numerology | Life path, birthday and personal year/month/day numbers, the Pythagoras square, money code, name numbers and compatibility by two birth dates | Calculated locally |
| 🧬 Human Design | Full chart from birth date, time and place: type, strategy, authority, profile, definition, incarnation cross, defined and open centers, channels and all planetary gates | Calculated locally with [astronomy-engine](https://github.com/cosinekitty/astronomy); birth place via [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) |
| 🍹 Cocktail | Random cocktail recipe with photo | [TheCocktailDB](https://www.thecocktaildb.com/) |
| 📅 New Year | Countdown to New Year | — |
| 🌐 Language | Switch between Ukrainian and Russian at any time | — |

### Admin tools

Available only to the Telegram account set in `ADMIN_ID`:

- **⚙️ Settings**: view every scheduled holiday broadcast with an exact text preview, enable/disable it, send it to all users or to testers only, and edit or reset its text.
- **👥 Testers**: choose test recipients with checkboxes.
- **✉️ Test broadcast**: pick a message, tick recipients, preview and send. Only the selected users receive it.
- **📊 Statistics**: total and new users, daily/weekly/monthly active users, languages, subscriptions, the most used features and the latest sign-ups.
- **🎁 Recipients list** and **❌ Remove user**.

### Scheduled jobs

| When (bot timezone) | Job |
|---|---|
| Dec 1, 24, 25, 28 and Jan 1 | Holiday broadcasts (configurable in ⚙️ Settings) |
| Daily at 08:30 | Magnetic storm alerts for subscribed users |
| Daily at 20:00 | Tomorrow's solar forecast for subscribed users |

---

## Getting started

### Requirements

- Node.js 18 or newer
- A Telegram bot token from [@BotFather](https://t.me/BotFather)
- A Firebase project with Firestore enabled and a service account key

### Installation

```bash
git clone https://github.com/AlexandrFedorenko/AlexBot.git
cd AlexBot
npm install
cp .env.example .env   # then fill in your values
```

### Running

```bash
# Development (TypeScript directly)
npm run dev

# Production
npm run build
npm start
```

The bot uses long polling, so it does not need a public URL. Run it from the project root: translations are loaded from `./locales`.

---

## Configuration

All settings are read from environment variables (see [`.env.example`](.env.example)).

| Variable | Required | Description |
|---|---|---|
| `BOT_API_TOKEN` | ✅ | Telegram bot token |
| `ADMIN_ID` | ✅ | Numeric Telegram ID of the admin |
| `TIMEZONE` | ✅ | Timezone for all schedules, e.g. `Europe/Kyiv`. Defaults to UTC |
| `FIREBASE_SERVICE_ACCOUNT_KEY_PATH` | ✅* | Path to the Firebase service account JSON file |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | ✅* | The whole service account JSON in one variable (alternative to the path) |
| `WEATHER_API_KEY` | ✅ | OpenWeather API key |
| `NBU_API_URL` | ✅ | NBU exchange rates endpoint |
| `COINGECKO_API_URL` | ✅ | CoinGecko simple price endpoint |
| `TMDB_API_KEY` | optional | Enables "What to watch" (v3 API key or v4 read access token) |
| `HOROSCOPE_API_URL`, `HOROSCOPE_API_KEY`, `HOROSCOPE_API_HOST` | optional | RapidAPI horoscope, used only if the free source is unavailable |

\* One of the two Firebase variables is required.

Optional features show a "not configured" message until their key is set.

---

## Project structure

```
├── bot.ts                  # Entry point: bot setup, error handler, schedulers
├── config/                 # Environment, broadcast schedule, city list
├── handlers/               # Telegram handlers, one file per feature
├── services/               # Firestore, external APIs and scheduled jobs
├── locales/                # uk.json and ru.json with all user-facing texts
├── utils/                  # i18n, menus, state, date and numerology helpers
└── types/                  # Shared TypeScript types
```

### Firestore collections

| Collection | Contents |
|---|---|
| `users` | Registered users (Telegram ID, username, sign-up date) |
| `user_prefs` | Per-user language, birth date, Human Design birth data, solar station and notification switches (document ID = Telegram ID) |
| `settings` | Admin broadcast settings and testers (`settings/bot`) |
| `stats_daily` | Daily usage counters for the admin statistics: active users and feature opens (document ID = date) |

### Translations

Every user-facing text lives in `locales/uk.json` and `locales/ru.json`. To change a text or button label, edit both files; keys must match. Placeholders such as `{city}` are filled in by the code.

---

## Deployment notes

- Set `TIMEZONE=Europe/Kyiv` on the server, otherwise scheduled messages use UTC.
- Keep the Firebase key out of the repository (`.gitignore` already excludes common key file names).
- A process manager such as PM2, Docker or Coolify is recommended for production:

```bash
npm run build
pm2 start dist/bot.js --name alexbot
```

---

## License

[MIT](LICENSE.txt)
