import { NextRequest, NextResponse } from 'next/server';
import { getStores, createStore, getDepartments, getEmployees } from '@/lib/dbService';
import { ensureStoreUserAccount, requireSession, requireSuperAdmin } from '@/lib/auth';
import { ensureCloudHydrated, syncCloudAfterWrite, getCloudSyncStatus, appendAuditLog, isCloudSyncEnabled } from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  await ensureCloudHydrated();
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const allStores = await getStores();
    const stores =
      auth.user.role === 'SUPER_ADMIN'
        ? allStores
        : allStores.filter((s) => s.id === auth.user.storeId);

    const allEmps = await getEmployees(
      auth.user.role === 'SUPER_ADMIN' ? undefined : auth.user.storeId || undefined
    );
    const storeEmployeeIds: Record<string, string[]> = {};
    for (const st of stores) {
      storeEmployeeIds[st.id] = [];
    }
    for (const emp of allEmps) {
      if (emp.storeId && storeEmployeeIds[emp.storeId]) {
        storeEmployeeIds[emp.storeId].push(emp.id);
      }
    }

    const res = NextResponse.json({
      stores,
      storeEmployeeIds,
      cloudPersistent: getCloudSyncStatus().available
    });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (error) {
    console.error('Erro na rota GET /api/stores:', error);
    return NextResponse.json(
      { error: 'Erro ao buscar lojas e filiais' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  await ensureCloudHydrated({ force: true, loadAudit: true });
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

    const cleanCode = String(code).trim().toUpperCase();
    const existingStores = await getStores();
    if (existingStores.some((s) => s.code.toUpperCase() === cleanCode)) {
      return NextResponse.json(
        { error: `A filial "${cleanCode}" já está cadastrada no sistema.` },
        { status: 409 }
      );
    }

    const store = await createStore({
      code: cleanCode,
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

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: store.id,
      storeCode: store.code,
      storeName: store.name,
      action: 'STORE_CREATE',
      entityName: `${store.code} — ${store.name}`,
      summary: `Cadastrou nova filial "${store.name}" (${store.code} • ${store.brand} • ${store.city}) com acesso ${storeAccount.email}`
    });

    // Persiste permanentemente na nuvem (nova loja + 5 setores padrão + acesso da filial)
    const cloudSaved = await syncCloudAfterWrite({ syncCore: true, syncAudit: true });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar o cadastro da filial no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }
    const departments = await getDepartments(store.id);

    return NextResponse.json({ success: true, store, departments, storeAccount, cloudSaved, auditLog });
  } catch (error) {
    console.error('Erro na rota POST /api/stores:', error);
    return NextResponse.json(
      { error: 'Erro ao cadastrar nova filial' },
      { status: 500 }
    );
  }
}
