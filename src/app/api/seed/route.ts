import { NextRequest, NextResponse } from 'next/server';
import { seedDefaultDataIfEmpty } from '@/lib/dbService';
import { requireSuperAdmin } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = requireSuperAdmin(request);
  if (auth.response) return auth.response;

  try {
    await seedDefaultDataIfEmpty();
    return NextResponse.json({ success: true, message: 'Dados iniciais verificados/populados com sucesso' });
  } catch (error) {
    console.error('Erro na rota POST /api/seed:', error);
    return NextResponse.json({ error: 'Erro ao executar seed' }, { status: 500 });
  }
}
