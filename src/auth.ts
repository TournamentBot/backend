import crypto from 'node:crypto';

export type TelegramUser = {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
};

export type InitData = {
  user: TelegramUser;
  authDate?: number;
};

export function parseAndValidateInitData(initData: string, botToken: string | undefined, maxAgeSeconds: number): InitData {
  if (!botToken) {
    throw new Error('BOT_TOKEN is required to validate initData');
  }
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) {
    throw new Error('Missing initData hash');
  }

  params.delete('hash');

  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculated = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');

  if (calculated !== hash) {
    throw new Error('Invalid initData hash');
  }

  const authDateRaw = params.get('auth_date');
  const authDate = authDateRaw ? Number(authDateRaw) : undefined;

  if (authDate && maxAgeSeconds > 0) {
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (nowSeconds - authDate > maxAgeSeconds) {
      throw new Error('initData is expired');
    }
  }

  const userRaw = params.get('user');
  if (!userRaw) {
    throw new Error('Missing user in initData');
  }

  const user = JSON.parse(userRaw) as TelegramUser;
  return { user, authDate };
}
