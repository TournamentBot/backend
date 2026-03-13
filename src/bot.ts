import { Markup, Telegraf } from 'telegraf';
import { config } from './config.js';
import { prisma } from './db.js';
import { Role } from '@prisma/client';

export function createBot() {
  const bot = new Telegraf(config.botToken);

  bot.start(async (ctx) => {
    const telegramId = String(ctx.from?.id ?? '');
    if (!telegramId) {
      return;
    }

    const displayName = [ctx.from?.first_name, ctx.from?.last_name]
      .filter(Boolean)
      .join(' ');

    await prisma.user.upsert({
      where: { telegramId },
      update: { displayName: displayName || ctx.from?.username || 'Пользователь' },
      create: {
        telegramId,
        displayName: displayName || ctx.from?.username || 'Пользователь',
        role: Role.parent
      }
    });

    await ctx.reply(
      'Выберите роль:',
      Markup.inlineKeyboard([
        [Markup.button.callback('Тренер', 'set_role_coach')],
        [Markup.button.callback('Родитель', 'set_role_parent')],
        [Markup.button.webApp('Открыть мини‑аппу', config.webappUrl)]
      ])
    );
  });

  bot.action('set_role_coach', async (ctx) => {
    const telegramId = String(ctx.from?.id ?? '');
    if (!telegramId) return;

    await prisma.user.upsert({
      where: { telegramId },
      update: { role: Role.coach },
      create: {
        telegramId,
        displayName: ctx.from?.username || ctx.from?.first_name || 'Пользователь',
        role: Role.coach
      }
    });

    await ctx.answerCbQuery('Роль обновлена: Тренер');
    await ctx.reply('Роль установлена: Тренер. Откройте мини‑аппу для работы.');
  });

  bot.action('set_role_parent', async (ctx) => {
    const telegramId = String(ctx.from?.id ?? '');
    if (!telegramId) return;

    await prisma.user.upsert({
      where: { telegramId },
      update: { role: Role.parent },
      create: {
        telegramId,
        displayName: ctx.from?.username || ctx.from?.first_name || 'Пользователь',
        role: Role.parent
      }
    });

    await ctx.answerCbQuery('Роль обновлена: Родитель');
    await ctx.reply('Роль установлена: Родитель. Откройте мини‑аппу для работы.');
  });

  bot.command('webapp', async (ctx) => {
    await ctx.reply(
      'Открыть мини‑аппу:',
      Markup.inlineKeyboard([[Markup.button.webApp('Открыть', config.webappUrl)]])
    );
  });

  return bot;
}
