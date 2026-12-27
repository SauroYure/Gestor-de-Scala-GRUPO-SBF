import { NextRequest, NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth';
import {
  ensureCloudHydrated,
  getCloudSyncStatus,
  readDatabase,
  writeDatabase,
  syncCloudAfterWrite,
  appendAuditLog
} from '@/lib/fileStorage';
import { AuthUser } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/data
 * Exclusivo para o Programador (SUPER_ADMIN): retorna TODOS os dados do sistema
 * (todas as lojas, times, colaboradores, escalas de todos os meses, contas e histórico completo de alterações).
 */
export async function GET(request: NextRequest) {
  const auth = requireSuperAdmin(request);
  if (auth.response) return auth.response;

  try {
    await ensureCloudHydrated({ force: true, loadAllMonths: true, loadAudit: true, loadFeedbacks: true });
    const db = readDatabase();
    const cloudStatus = getCloudSyncStatus();

    const safeUsers: AuthUser[] = (db.users || []).map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role,
      storeId: u.storeId,
      storeCode: u.storeCode ?? null,
      storeName: u.storeName ?? null,
      active: u.active
    }));

    const res = NextResponse.json({
      cloudStatus,
      lastUpdated: db.lastUpdated,
      stores: db.stores || [],
      departments: db.departments || [],
      employees: db.employees || [],
      shifts: db.shifts || [],
      users: safeUsers,
      auditLogs: db.auditLogs || [],
      feedbacks: db.feedbacks || []
    });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (error) {
    console.error('Erro na rota GET /api/admin/data:', error);
    return NextResponse.json(
      { error: 'Erro ao carregar o painel geral de dados.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/data
 * Exclusivo para o Programador (SUPER_ADMIN): restaura/importa um backup JSON completo.
 */
export async function POST(request: NextRequest) {
  const auth = requireSuperAdmin(request);
  if (auth.response) return auth.response;

  try {
    await ensureCloudHydrated({ force: true, loadAllMonths: true, loadAudit: true });
    const body = await request.json();
    const currentDb = readDatabase();

    if (!body || !Array.isArray(body.stores) || !Array.isArray(body.employees)) {
      return NextResponse.json(
        { error: 'Arquivo de backup inválido. Deve conter stores e employees.' },
        { status: 400 }
      );
    }

    const nextDb = {
      stores: body.stores,
      departments: Array.isArray(body.departments) ? body.departments : currentDb.departments,
      employees: body.employees,
      shifts: Array.isArray(body.shifts) ? body.shifts : currentDb.shifts,
      users: currentDb.users || [],
      auditLogs: Array.isArray(body.auditLogs) ? body.auditLogs : currentDb.auditLogs || [],
      feedbacks: Array.isArray(body.feedbacks) ? body.feedbacks : currentDb.feedbacks || [],
      lastUpdated: new Date().toISOString()
    };

    writeDatabase(nextDb);

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      action: 'STORE_CREATE',
      entityName: 'Backup Completo',
      summary: `Restaurou backup completo (${nextDb.stores.length} lojas, ${nextDb.employees.length} colaboradores, ${nextDb.shifts.length} turnos)`
    });

    const cloudSaved = await syncCloudAfterWrite({
      syncCore: true,
      syncAllMonths: true,
      syncAudit: true,
      syncFeedbacks: true
    });

    return NextResponse.json({
      success: true,
      cloudSaved,
      auditLog,
      counts: {
        stores: nextDb.stores.length,
        departments: nextDb.departments.length,
        employees: nextDb.employees.length,
        shifts: nextDb.shifts.length
      }
    });
  } catch (error) {
    console.error('Erro na rota POST /api/admin/data:', error);
    return NextResponse.json(
      { error: 'Erro ao restaurar backup JSON.' },
      { status: 500 }
    );
  }
}
