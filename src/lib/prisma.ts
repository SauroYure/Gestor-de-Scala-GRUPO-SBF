import type { PrismaClient as PrismaClientType } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClientType | null | undefined;
  prismaDisabled: boolean | undefined;
};

/**
 * Inicialização lazy, cacheada (inclusive em produção/Vercel) e segura do Prisma.
 * Evita criar múltiplas instâncias ou travar funções serverless quando o banco não está acessível.
 */
export function getPrismaClient(): PrismaClientType | null {
  if (globalForPrisma.prismaDisabled) {
    return null;
  }

  const dbUrl = (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL ||
    ''
  ).trim();
  if (!dbUrl) {
    return null;
  }

  // Evita timeout no host Supabase antigo já desativado (tenant/user not found)
  if (dbUrl.includes('wzhypshocmphorxioyhb')) {
    globalForPrisma.prismaDisabled = true;
    return null;
  }

  if (globalForPrisma.prisma !== undefined) {
    return globalForPrisma.prisma;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PrismaClient } = require('@prisma/client');
    const client: PrismaClientType = new PrismaClient({
      datasources: { db: { url: dbUrl } },
      log: ['error']
    });
    globalForPrisma.prisma = client;
    return client;
  } catch (err) {
    console.warn('PrismaClient indisponível neste ambiente, usando armazenamento JSON:', err);
    globalForPrisma.prisma = null;
    globalForPrisma.prismaDisabled = true;
    return null;
  }
}

export async function disablePrismaClient(): Promise<void> {
  globalForPrisma.prismaDisabled = true;
  const current = globalForPrisma.prisma;
  globalForPrisma.prisma = null;
  if (current) {
    try {
      await current.$disconnect();
    } catch {
      // ignora erro ao desconectar cliente com falha
    }
  }
}

/**
 * Reinicia o cliente Prisma após falha transitória (ex.: cold-start do Neon Postgres),
 * sem desabilitar permanentemente a conexão na instância serverless.
 */
export async function resetPrismaClient(): Promise<void> {
  const current = globalForPrisma.prisma;
  globalForPrisma.prisma = undefined;
  globalForPrisma.prismaDisabled = false;
  if (current) {
    try {
      await current.$disconnect();
    } catch {
      // ignora erro ao desconectar cliente com falha
    }
  }
}
