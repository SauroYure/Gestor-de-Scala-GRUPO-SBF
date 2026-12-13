import type { PrismaClient as PrismaClientType } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClientType | null | undefined;
};

/**
 * Inicialização lazy e segura do Prisma:
 * Se DATABASE_URL não estiver definida (ex.: Vercel usando JSON local),
 * nunca instancia o PrismaClient nem quebra o carregamento da Serverless Function.
 */
export function getPrismaClient(): PrismaClientType | null {
  if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.trim()) {
    return null;
  }

  if (globalForPrisma.prisma !== undefined) {
    return globalForPrisma.prisma;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PrismaClient } = require('@prisma/client');
    const client: PrismaClientType = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error']
    });
    if (process.env.NODE_ENV !== 'production') {
      globalForPrisma.prisma = client;
    }
    return client;
  } catch (err) {
    console.warn('PrismaClient indisponível neste ambiente, usando armazenamento JSON:', err);
    globalForPrisma.prisma = null;
    return null;
  }
}
