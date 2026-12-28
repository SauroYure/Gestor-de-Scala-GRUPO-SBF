import { NextRequest, NextResponse } from 'next/server';
import { getDepartments, createDepartment, updateDepartment, getEmployees } from '@/lib/dbService';
import { requireSession, resolveAuthorizedStoreId } from '@/lib/auth';
import { ensureCloudHydrated, syncCloudAfterWrite, getCloudSyncStatus, appendAuditLog, isCloudSyncEnabled } from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  await ensureCloudHydrated();
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const storeId = resolveAuthorizedStoreId(auth.user, searchParams.get('storeId'));
    const departments = await getDepartments(storeId);
    const res = NextResponse.json({
      departments,
      cloudPersistent: getCloudSyncStatus().available
    });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (error) {
    console.error('Erro na rota GET /api/departments:', error);
    return NextResponse.json(
      { error: 'Erro ao buscar departamentos/times' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  await ensureCloudHydrated({ force: true, loadAudit: true });
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const { name, storeId, leaderName, defaultEntryTime, defaultBreakTime, defaultExitTime } = body;

    if (!name || !String(name).trim()) {
      return NextResponse.json(
        { error: 'Nome do time / setor é obrigatório.' },
        { status: 400 }
      );
    }

    const authorizedStoreId = resolveAuthorizedStoreId(auth.user, storeId ? String(storeId) : undefined);
    if (!authorizedStoreId) {
      return NextResponse.json(
        { error: 'Selecione uma loja para criar o time.' },
        { status: 400 }
      );
    }

    const department = await createDepartment({
      name: String(name).trim(),
      storeId: authorizedStoreId,
      leaderName: leaderName ? String(leaderName).trim() : null,
      defaultEntryTime: defaultEntryTime ? String(defaultEntryTime).trim() : null,
      defaultBreakTime: defaultBreakTime ? String(defaultBreakTime).trim() : null,
      defaultExitTime: defaultExitTime ? String(defaultExitTime).trim() : null
    });

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: authorizedStoreId,
      action: 'DEPARTMENT_CREATE',
      entityName: department.name,
      summary: `Criou time "${department.name}"${department.leaderName ? ` (Líder: ${department.leaderName})` : ''}`
    });

    const cloudSaved = await syncCloudAfterWrite({ syncCore: true, syncAudit: true });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar o salvamento do time no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }

    return NextResponse.json({ success: true, department, auditLog });
  } catch (error) {
    console.error('Erro na rota POST /api/departments:', error);
    return NextResponse.json(
      { error: 'Erro ao criar novo time / setor' },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  await ensureCloudHydrated({ force: true, loadAudit: true });
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const {
      id,
      name,
      leaderName,
      defaultEntryTime,
      defaultBreakTime,
      defaultExitTime,
      memberIds,
      applyHoursToMembers
    } = body;

    if (!id) {
      return NextResponse.json(
        { error: 'ID do time / setor é obrigatório.' },
        { status: 400 }
      );
    }

    // Verificar isolamento de loja para usuários de filial
    if (auth.user.role !== 'SUPER_ADMIN') {
      const allDepts = await getDepartments();
      const targetDept = allDepts.find((d) => d.id === String(id));
      if (targetDept && targetDept.storeId && targetDept.storeId !== auth.user.storeId) {
        return NextResponse.json(
          { error: 'Você só pode gerenciar times da sua própria loja.' },
          { status: 403 }
        );
      }
    }

    let updated = await updateDepartment(
      String(id),
      {
        name: name !== undefined ? String(name) : undefined,
        leaderName: leaderName !== undefined ? (leaderName ? String(leaderName) : null) : undefined,
        defaultEntryTime:
          defaultEntryTime !== undefined ? (defaultEntryTime ? String(defaultEntryTime) : null) : undefined,
        defaultBreakTime:
          defaultBreakTime !== undefined ? (defaultBreakTime ? String(defaultBreakTime) : null) : undefined,
        defaultExitTime:
          defaultExitTime !== undefined ? (defaultExitTime ? String(defaultExitTime) : null) : undefined
      },
      {
        memberIds: Array.isArray(memberIds) ? memberIds.map(String) : undefined,
        applyHoursToMembers: Boolean(applyHoursToMembers)
      }
    );

    if (!updated && name && body.storeId) {
      const authorizedStoreId = resolveAuthorizedStoreId(auth.user, String(body.storeId));
      if (authorizedStoreId) {
        updated = await createDepartment({
          id: String(id),
          name: String(name).trim(),
          storeId: authorizedStoreId,
          leaderName: leaderName ? String(leaderName).trim() : null,
          defaultEntryTime: defaultEntryTime ? String(defaultEntryTime).trim() : null,
          defaultBreakTime: defaultBreakTime ? String(defaultBreakTime).trim() : null,
          defaultExitTime: defaultExitTime ? String(defaultExitTime).trim() : null
        });
      }
    }

    if (!updated) {
      return NextResponse.json({ error: 'Time / setor não encontrado.' }, { status: 404 });
    }

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: updated.storeId || null,
      action: 'DEPARTMENT_UPDATE',
      entityName: updated.name,
      summary: `Atualizou time "${updated.name}"${updated.leaderName ? ` (Líder: ${updated.leaderName})` : ''}${Array.isArray(memberIds) ? ` • ${memberIds.length} integrante(s)` : ''}`
    });

    const cloudSaved = await syncCloudAfterWrite({ syncCore: true, syncAudit: true });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar a atualização do time no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }
    const updatedEmployees = updated.storeId ? await getEmployees(updated.storeId) : [];

    return NextResponse.json({ success: true, department: updated, updatedEmployees, auditLog });
  } catch (error) {
    console.error('Erro na rota PUT /api/departments:', error);
    return NextResponse.json(
      { error: 'Erro ao atualizar time / setor' },
      { status: 500 }
    );
  }
}
