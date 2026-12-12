import { Context } from 'telegraf';

// User types
export interface User {
  telegramId: number;
  username: string;
  createdAt: string;
  docId?: string;
}

export interface UserData {
  telegramId: number;
  username: string;
  createdAt: string;
}

// User state types
export type WeatherState = 'today' | 'forecast' | 'manual_input';

export interface UserState {
  weatherState?: WeatherState;
  previousWeatherState?: WeatherState;
  horoscopeMenu?: boolean;
  removeUserState?: boolean;
  /** id of the broadcast whose text the admin is editing */
  editBroadcastId?: string;
  /** Free-text input the bot is waiting for */
  awaiting?: 'birthdate' | 'full_name' | 'partner_birthdate' | 'solar_city' | 'hd_date' | 'hd_time' | 'hd_place';
  /** Human Design birth data collected step by step */
  hdDraft?: { date?: string; time?: string };
}

// Broadcast settings types
export type BroadcastAudience = 'all' | 'testers';

export interface BroadcastOverride {
  enabled?: boolean;
  audience?: BroadcastAudience;
  /** Custom text; when absent the default text is used */
  text?: string;
}

export interface BotSettings {
  /** Telegram IDs of users who receive "testers only" broadcasts */
  testers: number[];
  broadcasts: Record<string, BroadcastOverride>;
}

// API Response types
export interface WeatherResponse {
  name: string;
  main: {
    temp: number;
    feels_like: number;
  };
  weather: Array<{
    description: string;
  }>;
}

export interface WeatherForecastResponse {
  city: {
    name: string;
  };
  list: Array<{
    dt: number;
    main: {
      temp: number;
      feels_like: number;
    };
    weather: Array<{
      description: string;
    }>;
  }>;
}


export interface CurrencyRate {
  cc: string;
  rate: number;
}

export interface CryptoResponse {
  bitcoin?: { usd: number };
  ethereum?: { usd: number };
  solana?: { usd: number };
  'the-open-network'?: { usd: number };
  dogecoin?: { usd: number };
}

export interface HoroscopeResponse {
  data: {
    date: string;
    horoscope_data: string;
  };
  status: number;
  success: boolean;
}

// Zodiac sign type
export type ZodiacSign =
  | 'aries'
  | 'taurus'
  | 'gemini'
  | 'cancer'
  | 'leo'
  | 'virgo'
  | 'libra'
  | 'scorpio'
  | 'sagittarius'
  | 'capricorn'
  | 'aquarius'
  | 'pisces';

// Context type
export type BotContext = Context;

