import type { Telegraf } from 'telegraf';
import type { Competition, Child, User } from '@prisma/client';

export async function notifyCoach(
  bot: Telegraf | null,
  coachTelegramId: string,
  competition: Competition,
  child: Child,
  parent: User,
  action: 'created' | 'updated' | 'canceled'
) {
  if (!bot) {
    return;
  }

  const actionLabel =
    action === 'created'
      ? 'Новая регистрация'
      : action === 'updated'
        ? 'Обновление регистрации'
        : 'Отмена регистрации';

  const birthYear = child.birthYear;
  const weight = child.weightKg;

  const text = [
    `${actionLabel}:`,
    `Соревнование: ${competition.title ?? 'Без названия'}`,
    `Дата: ${competition.date.toISOString().slice(0, 10)}`,
    `Место: ${competition.location}`,
    `Ребенок: ${child.fullName} (${birthYear} г.р., ${weight} кг)`,
    `Родитель: ${parent.displayName}`
  ].join('\n');

  await bot.telegram.sendMessage(coachTelegramId, text);
}
