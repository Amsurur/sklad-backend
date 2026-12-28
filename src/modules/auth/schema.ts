import { z } from 'zod';
import { refSchema, textSchema } from '../../lib/schemas.js';

export const loginBody = z.object({
  login: textSchema.min(1).toLowerCase(),
  password: z.string().min(1).max(128),
});
export const refreshBody = z.object({ refreshToken: z.string().min(1).max(200) });

export const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  login: z.string(),
  role: z.enum(['ADMIN', 'CASHIER']),
  shop: refSchema.nullable(),
});
export const tokensSchema = z.object({ accessToken: z.string(), refreshToken: z.string() });
export const authResponseSchema = tokensSchema.extend({ user: userSchema });

export type LoginBody = z.output<typeof loginBody>;
export type UserDto = z.input<typeof userSchema>;
export type TokensDto = z.input<typeof tokensSchema>;
export type AuthResponseDto = z.input<typeof authResponseSchema>;
