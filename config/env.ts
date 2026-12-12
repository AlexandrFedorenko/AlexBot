import dotenv from 'dotenv';

dotenv.config();

export const config = {
  bot: {
    token: process.env.BOT_API_TOKEN || '',
    adminId: parseInt(process.env.ADMIN_ID || '0', 10),
  },
  timezone: process.env.TIMEZONE || 'UTC',
  apis: {
    weather: {
      key: process.env.WEATHER_API_KEY || '',
    },
    horoscope: {
      url: process.env.HOROSCOPE_API_URL || '',
      key: process.env.HOROSCOPE_API_KEY || '',
      host: process.env.HOROSCOPE_API_HOST || '',
    },
    nbu: {
      url: process.env.NBU_API_URL || '',
    },
    coingecko: {
      url: process.env.COINGECKO_API_URL || '',
    },
    tmdb: {
      key: process.env.TMDB_API_KEY || '',
    },
    novaPoshta: {
      key: process.env.NOVA_POSHTA_API_KEY || '',
    },
    track17: {
      key: process.env.TRACK17_API_KEY || '',
    },
  },
  firebase: {
    serviceAccountKeyPath: process.env.FIREBASE_SERVICE_ACCOUNT_KEY_PATH || '',
  },
};

// Validate required environment variables
if (!config.bot.token || !config.bot.adminId || isNaN(config.bot.adminId)) {
  console.error('Error: BOT_API_TOKEN or ADMIN_ID is missing or invalid in .env');
  process.exit(1);
}

// Set timezone
process.env.TZ = config.timezone;

console.log('🕒 Current Server Time (Local):', new Date().toLocaleString());
console.log('🌍 Current Timezone:', Intl.DateTimeFormat().resolvedOptions().timeZone);

