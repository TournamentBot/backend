import dotenv from 'dotenv';

dotenv.config();

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env: ${name}`);
  }
  return value;
}

function optionalEnv(name: string): string | undefined {
  const value = process.env[name];
  return value || undefined;
}

const botEnabled = process.env.BOT_ENABLED !== '0';

export const config = {
  botToken: botEnabled ? requireEnv('BOT_TOKEN') : optionalEnv('BOT_TOKEN'),
  webappUrl: requireEnv('WEBAPP_URL'),
  port: Number(process.env.PORT ?? 3001),
  initDataMaxAgeSeconds: Number(process.env.INITDATA_MAX_AGE_SECONDS ?? 86400),
  allowUnsafeInitData: process.env.ALLOW_UNSAFE_INITDATA === '1',
  botEnabled
};
