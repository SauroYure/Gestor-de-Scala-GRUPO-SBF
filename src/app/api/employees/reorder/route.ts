import { NextRequest, NextResponse } from 'next/server';
import { reorderEmployees } from '@/lib/dbService';
import { requireSession, resolveAuthorizedStoreId } from '@/lib/auth';
import { ensureCloudHydrated, syncCloudAfterWrite, appendAuditLog, isCloudSyncEnabled } from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

/**
 * POST /api/employees/reorder
 * Salva a sequência personalizada (ordem vertical) dos colaboradores na tabela da escala.
 */
export async function POST(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    await ensureCloudHydrated({ force: true, loadAudit: true });
    const body = await request.json();
    const { storeId, orderedIds } = body;

    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return NextResponse.json(
        { error: 'Lista orderedIds é obrigatória.' },
        { status: 400 }
      );
    }

    const authorizedStoreId = resolveAuthorizedStoreId(
      auth.user,
      storeId ? String(storeId) : undefined
    );

    const updatedEmployees = await reorderEmployees(
      orderedIds.map(String),
      authorizedStoreId
    );

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: authorizedStoreId || null,
      action: 'EMPLOYEE_UPDATE',
      entityName: 'Ordem da Equipe',
      summary: `Reordenou a sequência de ${orderedIds.length} colaborador(es) na escala`
    });

    const cloudSaved = await syncCloudAfterWrite({ syncCore: true, syncAudit: true });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar a ordenação no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      employees: updatedEmployees,
      cloudSaved,
      auditLog
    });
  } catch (error) {
    console.error('Erro na rota POST /api/employees/reorder:', error);
    return NextResponse.json(
      { error: 'Erro ao salvar ordem dos colaboradores.' },
      { status: 500 }
    );
  }
}
