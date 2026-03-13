import express from 'express';
import { config } from './config.js';
import { createRouter } from './routes.js';
import type { Telegraf } from 'telegraf';

export function createServer(bot: Telegraf | null) {
  const app = express();

  app.use(express.json({ limit: '1mb' }));

  let allowedOrigin = '*';
  try {
    allowedOrigin = new URL(config.webappUrl).origin;
  } catch {
    allowedOrigin = '*';
  }

  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Init-Data, X-Telegram-Init-Data, X-Dev-Telegram-Id'
    );
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/api', createRouter(bot));

  return app;
}
