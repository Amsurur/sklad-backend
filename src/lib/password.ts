import argon2 from 'argon2';

export const hashPassword = (password: string) => argon2.hash(password);

let dummyHash: Promise<string> | undefined;

/**
 * Проверяет пароль. Если пользователя нет, всё равно считает hash, чтобы по
 * времени ответа нельзя было узнать, какие логины существуют.
 */
export async function verifyPassword(hash: string | undefined, password: string): Promise<boolean> {
  dummyHash ??= argon2.hash('no-such-user');
  const matches = await argon2.verify(hash ?? (await dummyHash), password);
  return matches && hash !== undefined;
}
