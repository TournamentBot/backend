import express from 'express';
import { z } from 'zod';
import type { Telegraf } from 'telegraf';
import { prisma } from './db.js';
import { config } from './config.js';
import { parseAndValidateInitData } from './auth.js';
import { notifyCoach } from './notify.js';
import { RegistrationStatus, Role, type User, Prisma } from '@prisma/client';

const competitionInput = z.object({
  title: z.string().min(1).max(120).optional(),
  location: z.string().min(3).max(200),
  date: z.string().min(8),
  allowedBirthYears: z.array(z.number().int().min(1900).max(2100)).optional()
});

const childInput = z.object({
  fullName: z.string().min(3).max(200),
  birthYear: z.number().int().min(1900).max(2100),
  weightKg: z.number().min(10).max(300)
});

const registrationInput = z.object({
  competitionId: z.string().min(1),
  childId: z.string().min(1)
});

const registrationUpdateInput = z.object({
  status: z.enum(['active', 'canceled']).optional()
});

type AuthedRequest = express.Request & { user: User };

function getDisplayName(user: { first_name?: string; last_name?: string; username?: string }) {
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ');
  return name || user.username || 'Пользователь';
}

function getInitDataFromRequest(req: express.Request): string | undefined {
  const header = req.header('x-init-data') || req.header('x-telegram-init-data');
  if (header) return header;

  const auth = req.header('authorization');
  if (auth && auth.toLowerCase().startsWith('tma ')) {
    return auth.slice(4);
  }

  if (typeof req.query.initData === 'string') return req.query.initData;
  return undefined;
}

function getDevTelegramId(req: express.Request): string | undefined {
  const header = req.header('x-dev-telegram-id');
  if (header) return header;
  if (typeof req.query.devTelegramId === 'string') return req.query.devTelegramId;
  return undefined;
}

async function authMiddleware(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  try {
    const initData = getInitDataFromRequest(req);
    const devTelegramId = getDevTelegramId(req);

    if (!initData && config.allowUnsafeInitData && devTelegramId) {
      const dbUser = await prisma.user.upsert({
        where: { telegramId: devTelegramId },
        update: {},
        create: {
          telegramId: devTelegramId,
          displayName: `DevUser ${devTelegramId}`,
          role: Role.parent
        }
      });
      req.user = dbUser;
      return next();
    }

    if (!initData) {
      return res.status(401).json({ error: 'Missing initData' });
    }

    const { user } = parseAndValidateInitData(initData, config.botToken, config.initDataMaxAgeSeconds);
    const telegramId = String(user.id);

    const dbUser = await prisma.user.upsert({
      where: { telegramId },
      update: { displayName: getDisplayName(user) },
      create: {
        telegramId,
        displayName: getDisplayName(user),
        role: Role.parent
      }
    });

    req.user = dbUser;
    next();
  } catch (error) {
    res.status(401).json({ error: error instanceof Error ? error.message : 'Unauthorized' });
  }
}

export function createRouter(bot: Telegraf | null) {
  const router = express.Router();

  router.post('/auth', async (req, res) => {
    try {
      const initData = req.body?.initData || getInitDataFromRequest(req);
      const devTelegramId = getDevTelegramId(req);

      if (!initData && config.allowUnsafeInitData && devTelegramId) {
        const dbUser = await prisma.user.upsert({
          where: { telegramId: devTelegramId },
          update: {},
          create: {
            telegramId: devTelegramId,
            displayName: `DevUser ${devTelegramId}`,
            role: Role.parent
          }
        });

        return res.json({ user: dbUser });
      }

      if (!initData) {
        return res.status(400).json({ error: 'initData required' });
      }

      const { user } = parseAndValidateInitData(initData, config.botToken, config.initDataMaxAgeSeconds);
      const telegramId = String(user.id);

      const dbUser = await prisma.user.upsert({
        where: { telegramId },
        update: { displayName: getDisplayName(user) },
        create: {
          telegramId,
          displayName: getDisplayName(user),
          role: Role.parent
        }
      });

      res.json({ user: dbUser });
    } catch (error) {
      res.status(401).json({ error: error instanceof Error ? error.message : 'Unauthorized' });
    }
  });

  router.use(authMiddleware);

  router.get('/me', (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  router.get('/competitions', async (req: AuthedRequest, res) => {
    const { from, to, q, mine } = req.query;

    const where: Prisma.CompetitionWhereInput = {};

    if (from && typeof from === 'string') {
      where.date = { ...(where.date ?? {}), gte: new Date(`${from}T00:00:00.000Z`) };
    }

    if (to && typeof to === 'string') {
      where.date = { ...(where.date ?? {}), lte: new Date(`${to}T23:59:59.999Z`) };
    }

    if (q && typeof q === 'string') {
      where.location = { contains: q, mode: 'insensitive' };
    }

    if (mine === '1') {
      if (req.user.role !== Role.coach) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      where.coachId = req.user.id;
    }

    const competitions = await prisma.competition.findMany({
      where,
      orderBy: { date: 'asc' }
    });

    res.json({ competitions });
  });

  router.post('/competitions', async (req: AuthedRequest, res) => {
    if (req.user.role !== Role.coach) {
      return res.status(403).json({ error: 'Only coach can create competitions' });
    }

    const parsed = competitionInput.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const allowedBirthYears = parsed.data.allowedBirthYears
      ? Array.from(new Set(parsed.data.allowedBirthYears)).sort((a, b) => a - b)
      : [];

    const competition = await prisma.competition.create({
      data: {
        title: parsed.data.title,
        location: parsed.data.location,
        date: new Date(parsed.data.date),
        allowedBirthYears,
        coachId: req.user.id
      }
    });

    res.json({ competition });
  });

  router.get('/children', async (req: AuthedRequest, res) => {
    if (req.user.role !== Role.parent) {
      return res.status(403).json({ error: 'Only parent can access children' });
    }

    const children = await prisma.child.findMany({
      where: { parentId: req.user.id },
      orderBy: { fullName: 'asc' }
    });

    res.json({ children });
  });

  router.post('/children', async (req: AuthedRequest, res) => {
    if (req.user.role !== Role.parent) {
      return res.status(403).json({ error: 'Only parent can create children' });
    }

    const parsed = childInput.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const child = await prisma.child.create({
      data: {
        parentId: req.user.id,
        fullName: parsed.data.fullName,
        birthYear: parsed.data.birthYear,
        weightKg: parsed.data.weightKg
      }
    });

    res.json({ child });
  });

  router.patch('/children/:id', async (req: AuthedRequest, res) => {
    if (req.user.role !== Role.parent) {
      return res.status(403).json({ error: 'Only parent can update children' });
    }

    const parsed = childInput.partial().safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const child = await prisma.child.findFirst({
      where: { id: req.params.id, parentId: req.user.id }
    });

    if (!child) {
      return res.status(404).json({ error: 'Child not found' });
    }

    const updated = await prisma.child.update({
      where: { id: child.id },
      data: parsed.data
    });

    res.json({ child: updated });
  });

  router.get('/registrations', async (req: AuthedRequest, res) => {
    if (req.user.role !== Role.parent) {
      return res.status(403).json({ error: 'Only parent can access registrations' });
    }

    const registrations = await prisma.registration.findMany({
      where: {
        child: { parentId: req.user.id }
      },
      include: {
        competition: true,
        child: true
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ registrations });
  });

  router.post('/registrations', async (req: AuthedRequest, res) => {
    if (req.user.role !== Role.parent) {
      return res.status(403).json({ error: 'Only parent can register' });
    }

    const parsed = registrationInput.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const child = await prisma.child.findFirst({
      where: { id: parsed.data.childId, parentId: req.user.id }
    });
    if (!child) {
      return res.status(404).json({ error: 'Child not found' });
    }

    const competition = await prisma.competition.findUnique({
      where: { id: parsed.data.competitionId },
      include: { coach: true }
    });
    if (!competition) {
      return res.status(404).json({ error: 'Competition not found' });
    }

    if (competition.allowedBirthYears.length > 0 && !competition.allowedBirthYears.includes(child.birthYear)) {
      return res.status(400).json({ error: 'Birth year not allowed for this competition' });
    }

    const existing = await prisma.registration.findUnique({
      where: { competitionId_childId: { competitionId: competition.id, childId: child.id } }
    });

    const registration = await prisma.registration.upsert({
      where: { competitionId_childId: { competitionId: competition.id, childId: child.id } },
      update: { status: RegistrationStatus.active },
      create: {
        competitionId: competition.id,
        childId: child.id,
        status: RegistrationStatus.active
      }
    });

    const action = existing ? 'updated' : 'created';
    await notifyCoach(bot, competition.coach.telegramId, competition, child, req.user, action);

    res.json({ registration });
  });

  router.patch('/registrations/:id', async (req: AuthedRequest, res) => {
    if (req.user.role !== Role.parent) {
      return res.status(403).json({ error: 'Only parent can update registrations' });
    }

    const parsed = registrationUpdateInput.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const registration = await prisma.registration.findUnique({
      where: { id: req.params.id },
      include: {
        child: true,
        competition: { include: { coach: true } }
      }
    });

    if (!registration || registration.child.parentId !== req.user.id) {
      return res.status(404).json({ error: 'Registration not found' });
    }

    const updated = await prisma.registration.update({
      where: { id: registration.id },
      data: {
        status: parsed.data.status ? (parsed.data.status as RegistrationStatus) : registration.status
      }
    });

    const action = updated.status === RegistrationStatus.canceled ? 'canceled' : 'updated';
    await notifyCoach(bot, registration.competition.coach.telegramId, registration.competition, registration.child, req.user, action);

    res.json({ registration: updated });
  });

  return router;
}
