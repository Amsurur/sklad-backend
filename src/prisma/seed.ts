/* eslint-disable no-console */
import { z } from 'zod';
import '../config/index.js';
import { hashPassword } from '../lib/password.js';
import { prisma } from '../lib/prisma.js';
import { seed } from './seed-data.js';

const env = z
  .object({
    SEED_ADMIN_LOGIN: z.string().trim().toLowerCase().min(3).default('admin'),
    SEED_ADMIN_PASSWORD: z.string().min(8),
    SEED_CASHIER_PASSWORD: z.string().min(8),
  })
  .parse(process.env);

try {
  if ((await prisma.user.count()) > 0) {
    console.log('В базе уже есть данные, seed пропущен.');
  } else {
    const users = {
      adminLogin: env.SEED_ADMIN_LOGIN,
      adminHash: await hashPassword(env.SEED_ADMIN_PASSWORD),
      cashierHash: await hashPassword(env.SEED_CASHIER_PASSWORD),
    };
    await prisma.$transaction((tx) => seed(tx, users), { timeout: 60_000 });
    console.log(`Готово. Логины: ${env.SEED_ADMIN_LOGIN}, kassa1, kassa2. Пароли в .env`);
  }
} finally {
  await prisma.$disconnect();
}
