import { z } from 'zod';
import { idSchema, nameSchema, patchOf, refSchema } from '../../lib/schemas.js';

const passwordSchema = z.string().min(8).max(128);

export const cashierInput = z.object({
  name: nameSchema,
  login: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(32)
    .regex(/^[a-z0-9._-]+$/, 'Только латинские буквы, цифры, точка, _ и -'),
  password: passwordSchema,
  shopId: idSchema,
});
export const cashierPatch = patchOf(
  z.object({
    name: nameSchema,
    shopId: idSchema,
    password: passwordSchema,
    isActive: z.boolean(),
  }),
);

export const cashierSchema = z.object({
  id: z.string(),
  name: z.string(),
  login: z.string(),
  shop: refSchema,
  isActive: z.boolean(),
});
