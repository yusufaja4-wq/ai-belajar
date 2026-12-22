import dotenv from 'dotenv';

dotenv.config();

export const ENV = {
  PORT: Number(process.env.PORT) || 3000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  IS_PROD: process.env.NODE_ENV === 'production',
  APP_URL: process.env.APP_URL || '',
  RATE_LIMIT_WINDOW_MS: Math.max(10_000, Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000),
  RATE_LIMIT_MAX_REQUESTS: Math.max(20, Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 120),
  AUTH_RATE_LIMIT_MAX: 25,
  GEMINI_CONFIGURED: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
};
