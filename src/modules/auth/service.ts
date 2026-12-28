import { config } from '../../config/index.js';
import { AppError } from '../../lib/errors.js';
import { verifyPassword } from '../../lib/password.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { createRefreshToken, hashToken, signAccessToken } from '../../lib/tokens.js';
import type { AuthResponseDto, LoginBody, TokensDto, UserDto } from './schema.js';

const userSelect = {
  id: true,
  name: true,
  login: true,
  role: true,
  shop: { select: { id: true, name: true } },
} as const;

async function issueTokens(tx: Tx, userId: string): Promise<TokensDto> {
  const refreshToken = createRefreshToken();
  await tx.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(Date.now() + config.REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return { accessToken: signAccessToken(userId), refreshToken };
}

export async function login({ login, password }: LoginBody): Promise<AuthResponseDto> {
  const found = await prisma.user.findUnique({
    where: { login },
    select: { ...userSelect, passwordHash: true, isActive: true },
  });
  const passwordOk = await verifyPassword(found?.passwordHash, password);
  if (!found || !passwordOk || !found.isActive) throw AppError.invalidCredentials();

  const { passwordHash: _hash, isActive: _active, ...user } = found;
  return { ...(await issueTokens(prisma, user.id)), user };
}

export async function refresh(refreshToken: string): Promise<TokensDto> {
  const tokenHash = hashToken(refreshToken);
  return prisma.$transaction(async (tx) => {
    // Один token можно обменять один раз, даже если пришли два запроса сразу
    const { count } = await tx.refreshToken.updateMany({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { isActive: true },
      },
      data: { revokedAt: new Date() },
    });
    if (count === 0) throw AppError.unauthorized();

    const { userId } = await tx.refreshToken.findUniqueOrThrow({ where: { tokenHash } });
    return issueTokens(tx, userId);
  });
}

export async function logout(userId: string, refreshToken: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, tokenHash: hashToken(refreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getMe(userId: string): Promise<UserDto> {
  return prisma.user.findUniqueOrThrow({ where: { id: userId }, select: userSelect });
}
