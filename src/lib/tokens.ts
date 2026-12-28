import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';

export function signAccessToken(userId: string): string {
  return jwt.sign({}, config.JWT_ACCESS_SECRET, {
    subject: userId,
    algorithm: 'HS256',
    expiresIn: config.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
  });
}

/** Возвращает userId или null, если token неверный или истёк */
export function verifyAccessToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, config.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
    return typeof payload === 'object' && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

/** Refresh token: случайная строка. В базе хранится только её hash. */
export const createRefreshToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Token ссылки оптовика */
export const createLinkToken = () => randomBytes(16).toString('base64url');
