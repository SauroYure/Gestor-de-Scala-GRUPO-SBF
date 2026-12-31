import { NextRequest, NextResponse } from 'next/server';
import { getStores, createStore, updateStore, deleteStore, getDepartments, getEmployees } from '@/lib/dbService';
import { ensureStoreUserAccount, requireSession, requireSuperAdmin, SUPER_ADMIN_EMAIL } from '@/lib/auth';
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

/**
 * PUT /api/stores
 * Edita informações de uma loja/filial (código, nome, bandeira, cidade) — exclusivo SUPER_ADMIN.
 */
export async function PUT(request: NextRequest) {
  const auth = requireSuperAdmin(request);
  if (auth.response) return auth.response;

  try {
    await ensureCloudHydrated({ force: true, loadAudit: true, loadFeedbacks: true });
    const body = await request.json();
    const { id, code, name, brand, city } = body;

    if (!id || !code || !name) {
      return NextResponse.json(
        { error: 'ID, Código e Nome da loja são obrigatórios.' },
        { status: 400 }
      );
    }

    const cleanCode = String(code).trim().toUpperCase();
    const cleanName = String(name).trim();
    const existingStores = await getStores();
    const duplicate = existingStores.find(
      (s) => s.id !== String(id) && s.code.toUpperCase() === cleanCode
    );
    if (duplicate) {
      return NextResponse.json(
        { error: `Já existe outra filial cadastrada com o código "${cleanCode}".` },
        { status: 409 }
      );
    }

    const updated = await updateStore(String(id), {
      code: cleanCode,
      name: cleanName,
      brand: brand || undefined,
      city: city !== undefined ? String(city).trim() : undefined
    });

    if (!updated) {
      return NextResponse.json({ error: 'Loja não encontrada.' }, { status: 404 });
    }

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: updated.id,
      storeCode: updated.code,
      storeName: updated.name,
      action: 'STORE_UPDATE',
      entityName: `${updated.code} — ${updated.name}`,
      summary: `Editou informações da loja "${updated.name}" (${updated.code} • ${updated.brand} • ${updated.city})`
    });

    const cloudSaved = await syncCloudAfterWrite({
      syncCore: true,
      syncAudit: true,
      syncFeedbacks: true
    });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar a atualização da loja no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }

    return NextResponse.json({ success: true, store: updated, cloudSaved, auditLog });
  } catch (error) {
    console.error('Erro na rota PUT /api/stores:', error);
    return NextResponse.json(
      { error: 'Erro ao atualizar informações da loja.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/stores?id=...
 * Exclusão definitiva de loja/filial — RESTRITA EXCLUSIVAMENTE a Sauro@gruposbf.com.br (SUPER_ADMIN).
 */
export async function DELETE(request: NextRequest) {
  const auth = requireSuperAdmin(request);
  if (auth.response) return auth.response;

  if (auth.user.email.toLowerCase() !== SUPER_ADMIN_EMAIL) {
    return NextResponse.json(
      { error: 'Apenas Sauro@gruposbf.com.br tem permissão para excluir lojas.' },
      { status: 403 }
    );
  }

  try {
    await ensureCloudHydrated({
      force: true,
      loadAllMonths: true,
      loadAudit: true,
      loadFeedbacks: true
    });

    const { searchParams } = new URL(request.url);
    const id = (searchParams.get('id') || '').trim();

    if (!id) {
      return NextResponse.json(
        { error: 'ID da loja é obrigatório para exclusão.' },
        { status: 400 }
      );
    }

    const existingStores = await getStores();
    if (existingStores.length <= 1) {
      return NextResponse.json(
        { error: 'Não é possível excluir a última loja cadastrada no sistema.' },
        { status: 400 }
      );
    }

    const result = await deleteStore(id);
    if (!result.deleted || !result.removedStore) {
      return NextResponse.json(
        { error: 'Loja não encontrada.' },
        { status: 404 }
      );
    }

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: result.removedStore.id,
      storeCode: result.removedStore.code,
      storeName: result.removedStore.name,
      action: 'STORE_DELETE',
      entityName: `${result.removedStore.code} — ${result.removedStore.name}`,
      summary: `Excluiu loja "${result.removedStore.name}" (${result.removedStore.code}) com ${result.removedEmployeesCount} colaborador(es) e ${result.removedDepartmentsCount} time(s)`
    });

    const cloudSaved = await syncCloudAfterWrite({
      syncCore: true,
      syncAllMonths: true,
      syncAudit: true,
      syncFeedbacks: true
    });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar a exclusão da loja no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      deletedStoreId: id,
      removedStore: result.removedStore,
      cloudSaved,
      auditLog
    });
  } catch (error) {
    console.error('Erro na rota DELETE /api/stores:', error);
    return NextResponse.json(
      { error: 'Erro ao excluir filial.' },
      { status: 500 }
    );
  }
}
