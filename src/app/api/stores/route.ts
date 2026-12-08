import { NextRequest, NextResponse } from 'next/server';
import { getStores, createStore } from '@/lib/dbService';
import { ensureStoreUserAccount, requireSession, requireSuperAdmin } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const allStores = await getStores();
    const stores =
      auth.user.role === 'SUPER_ADMIN'
        ? allStores
        : allStores.filter((s) => s.id === auth.user.storeId);

    return NextResponse.json({ stores });
  } catch (error) {
    console.error('Erro na rota GET /api/stores:', error);
    return NextResponse.json(
      { error: 'Erro ao buscar lojas e filiais' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = requireSuperAdmin(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const { code, name, brand, city, accessEmail, accessPassword } = body;

    if (!code || !name) {
      return NextResponse.json(
        { error: 'Código e Nome da filial são obrigatórios' },
        { status: 400 }
      );
    }

    const store = await createStore({
      code: String(code).trim().toUpperCase(),
      name: String(name).trim(),
      brand: brand || 'Centauro',
      city: city ? String(city).trim() : 'São Paulo - SP'
    });

    // Cria automaticamente o acesso isolado para a nova filial
    const storeAccount = ensureStoreUserAccount(
      store,
      accessEmail ? String(accessEmail) : undefined,
      accessPassword ? String(accessPassword) : undefined
    );

    return NextResponse.json({ success: true, store, storeAccount });
  } catch (error) {
    console.error('Erro na rota POST /api/stores:', error);
    return NextResponse.json(
      { error: 'Erro ao cadastrar nova filial' },
      { status: 500 }
    );
  }
}
