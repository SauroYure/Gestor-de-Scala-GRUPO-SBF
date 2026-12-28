import { NextRequest, NextResponse } from 'next/server';
import {
  getEmployees,
  createEmployee,
  deleteEmployee,
  updateEmployee,
  getShiftsForMonth,
  saveBatchShifts
} from '@/lib/dbService';
import { generateCLTSchedule } from '@/lib/scheduleEngine';
import { ShiftEntry, isAbsenceStatus } from '@/lib/types';
import { requireSession, resolveAuthorizedStoreId } from '@/lib/auth';
import { ensureCloudHydrated, syncCloudAfterWrite, appendAuditLog, isCloudSyncEnabled } from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  await ensureCloudHydrated();
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const storeId = resolveAuthorizedStoreId(auth.user, searchParams.get('storeId'));
    const departmentId = searchParams.get('departmentId') || undefined;
    const employees = await getEmployees(storeId, departmentId);
    return NextResponse.json({ employees });
  } catch (error) {
    console.error('Erro na rota GET /api/employees:', error);
    return NextResponse.json({ error: 'Erro ao buscar colaboradores' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const {
      name,
      matricula,
      role,
      workSector,
      storeId,
      departmentId,
      entryTime,
      breakTime,
      exitTime,
      preferredWeekdayOff,
      secondPreferredWeekdayOff,
      year,
      month
    } = body;

    if (!name || !matricula) {
      return NextResponse.json(
        { error: 'Nome e matrícula são obrigatórios.' },
        { status: 400 }
      );
    }

    const now = new Date();
    const targetYear = year ? parseInt(String(year), 10) : now.getFullYear();
    const targetMonth = month ? parseInt(String(month), 10) : now.getMonth() + 1;
    const monthKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
    const nextYear = targetMonth === 12 ? targetYear + 1 : targetYear;
    const nextMonth = targetMonth === 12 ? 1 : targetMonth + 1;
    const nextMonthKey = `${nextYear}-${String(nextMonth).padStart(2, '0')}`;

    // Hidratar core + os 2 meses alvo + logs ANTES de gravar (nunca depois, para não sobrescrever em memória!)
    await ensureCloudHydrated({
      force: true,
      targetMonths: [monthKey, nextMonthKey],
      loadAudit: true
    });

    const authorizedStoreId = resolveAuthorizedStoreId(auth.user, storeId ? String(storeId) : undefined);
    const pref1 = preferredWeekdayOff !== undefined && preferredWeekdayOff !== null ? parseInt(String(preferredWeekdayOff), 10) : 0;
    const rawPref2 =
      secondPreferredWeekdayOff !== undefined && secondPreferredWeekdayOff !== null && secondPreferredWeekdayOff !== ''
        ? parseInt(String(secondPreferredWeekdayOff), 10)
        : null;
    const pref2 =
      rawPref2 !== null && !Number.isNaN(rawPref2) && rawPref2 >= 0 && rawPref2 <= 6 && rawPref2 !== pref1
        ? rawPref2
        : null;

    const employee = await createEmployee({
      name: String(name).trim(),
      matricula: String(matricula).trim().toUpperCase(),
      role: role ? String(role).trim() : null,
      workSector: workSector ? String(workSector).trim() : null,
      storeId: authorizedStoreId,
      departmentId: departmentId ? String(departmentId) : undefined,
      regime: '5x2',
      entryTime: entryTime ? String(entryTime).trim() : undefined,
      breakTime: breakTime ? String(breakTime).trim() : undefined,
      exitTime: exitTime ? String(exitTime).trim() : undefined,
      preferredWeekdayOff: pref1,
      secondPreferredWeekdayOff: pref2
    });

    // Gerar automaticamente a escala 5x2 do mês atual e do mês seguinte para o novo colaborador
    const employeeShifts = generateCLTSchedule({
      year: targetYear,
      month: targetMonth,
      employees: [employee],
      existingShifts: []
    });
    await saveBatchShifts(employeeShifts);

    const nextMonthShifts = generateCLTSchedule({
      year: nextYear,
      month: nextMonth,
      employees: [employee],
      existingShifts: []
    });
    await saveBatchShifts(nextMonthShifts);

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: employee.storeId || authorizedStoreId || null,
      action: 'EMPLOYEE_CREATE',
      entityName: employee.name,
      summary: `Cadastrou colaborador "${employee.name}" (${employee.matricula}) • ${employee.role || 'Sem cargo'}${employee.workSector ? ` • ${employee.workSector}` : ''} • ${employee.entryTime}–${employee.exitTime}`
    });

    const cloudSaved = await syncCloudAfterWrite({
      syncCore: true,
      shiftMonths: [monthKey, nextMonthKey],
      syncAudit: true
    });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar o salvamento no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      employee,
      updatedShifts: employeeShifts,
      nextMonthShifts,
      nextYear,
      nextMonth,
      cloudSaved,
      auditLog
    });
  } catch (error) {
    console.error('Erro na rota POST /api/employees:', error);
    return NextResponse.json({ error: 'Erro ao criar colaborador' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  await ensureCloudHydrated({ force: true, loadAudit: true });
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'ID do colaborador é obrigatório.' }, { status: 400 });
    }

    const allBeforeDel = await getEmployees();
    const targetEmpBeforeDel = allBeforeDel.find((e) => e.id === id);

    if (auth.user.role !== 'SUPER_ADMIN') {
      if (
        targetEmpBeforeDel &&
        targetEmpBeforeDel.storeId &&
        targetEmpBeforeDel.storeId !== auth.user.storeId
      ) {
        return NextResponse.json(
          { error: 'Você só pode remover colaboradores da sua própria loja.' },
          { status: 403 }
        );
      }
    }

    const success = await deleteEmployee(id);
    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: targetEmpBeforeDel?.storeId || auth.user.storeId || null,
      action: 'EMPLOYEE_DELETE',
      entityName: targetEmpBeforeDel?.name || id,
      summary: `Removeu colaborador "${targetEmpBeforeDel?.name || id}"${targetEmpBeforeDel?.matricula ? ` (${targetEmpBeforeDel.matricula})` : ''}`
    });
    if (success) {
      const cloudSaved = await syncCloudAfterWrite({ syncCore: true, syncAudit: true });
      if (isCloudSyncEnabled() && !cloudSaved) {
        return NextResponse.json(
          { error: 'Não foi possível confirmar a exclusão no banco de dados. Tente novamente.' },
          { status: 503 }
        );
      }
    }
    return NextResponse.json({ success, auditLog });
  } catch (error) {
    console.error('Erro na rota DELETE /api/employees:', error);
    return NextResponse.json({ error: 'Erro ao remover colaborador' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const {
      id,
      name,
      matricula,
      role,
      workSector,
      storeId,
      departmentId,
      entryTime,
      breakTime,
      exitTime,
      preferredWeekdayOff,
      secondPreferredWeekdayOff,
      year,
      month,
      applyToSchedule
    } = body;

    if (!id) {
      return NextResponse.json(
        { error: 'ID do colaborador é obrigatório para atualização.' },
        { status: 400 }
      );
    }

    const shouldApplyToSchedule = applyToSchedule !== false;
    const now = new Date();
    const targetYear = year ? parseInt(String(year), 10) : now.getFullYear();
    const targetMonth = month ? parseInt(String(month), 10) : now.getMonth() + 1;
    const monthKey = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
    const nextYear = targetMonth === 12 ? targetYear + 1 : targetYear;
    const nextMonth = targetMonth === 12 ? 1 : targetMonth + 1;
    const nextMonthKey = `${nextYear}-${String(nextMonth).padStart(2, '0')}`;

    // Hidratar core + meses alvo + logs ANTES de alterar o colaborador (evita sobrescrever a edição em memória!)
    await ensureCloudHydrated({
      force: true,
      targetMonths: shouldApplyToSchedule ? [monthKey, nextMonthKey] : [],
      loadAudit: true
    });

    const allEmpsForCheck = await getEmployees();
    const existingEmp = allEmpsForCheck.find((e) => e.id === String(id));

    if (
      auth.user.role !== 'SUPER_ADMIN' &&
      existingEmp &&
      existingEmp.storeId &&
      existingEmp.storeId !== auth.user.storeId
    ) {
      return NextResponse.json(
        { error: 'Você só pode editar colaboradores da sua própria loja.' },
        { status: 403 }
      );
    }

    const authorizedStoreId =
      auth.user.role === 'SUPER_ADMIN'
        ? storeId !== undefined
          ? String(storeId)
          : undefined
        : auth.user.storeId || undefined;

    let updated = await updateEmployee(String(id), {
      name: name !== undefined ? String(name).trim() : undefined,
      matricula: matricula !== undefined ? String(matricula).trim().toUpperCase() : undefined,
      role: role !== undefined ? (role ? String(role).trim() : null) : undefined,
      workSector: workSector !== undefined ? (workSector ? String(workSector).trim() : null) : undefined,
      storeId: authorizedStoreId,
      departmentId: departmentId !== undefined ? String(departmentId) : undefined,
      regime: '5x2',
      entryTime: entryTime !== undefined ? String(entryTime).trim() : undefined,
      breakTime: breakTime !== undefined ? String(breakTime).trim() : undefined,
      exitTime: exitTime !== undefined ? String(exitTime).trim() : undefined,
      preferredWeekdayOff:
        preferredWeekdayOff !== undefined && preferredWeekdayOff !== null
          ? parseInt(String(preferredWeekdayOff), 10)
          : undefined,
      secondPreferredWeekdayOff:
        secondPreferredWeekdayOff === null || secondPreferredWeekdayOff === ''
          ? null
          : secondPreferredWeekdayOff !== undefined
          ? parseInt(String(secondPreferredWeekdayOff), 10)
          : undefined
    });

    // Fallback serverless: se o colaborador foi criado no navegador e esta instância não tem o registro,
    // recria o registro de forma transparente em vez de retornar 404.
    if (!updated && name && matricula) {
      const pref1 =
        preferredWeekdayOff !== undefined && preferredWeekdayOff !== null
          ? parseInt(String(preferredWeekdayOff), 10)
          : 0;
      const rawPref2 =
        secondPreferredWeekdayOff !== undefined &&
        secondPreferredWeekdayOff !== null &&
        secondPreferredWeekdayOff !== ''
          ? parseInt(String(secondPreferredWeekdayOff), 10)
          : null;
      updated = await createEmployee({
        id: String(id),
        name: String(name).trim(),
        matricula: String(matricula).trim().toUpperCase(),
        role: role ? String(role).trim() : null,
        workSector: workSector ? String(workSector).trim() : null,
        storeId: authorizedStoreId,
        departmentId: departmentId ? String(departmentId) : undefined,
        regime: '5x2',
        entryTime: entryTime ? String(entryTime).trim() : undefined,
        breakTime: breakTime ? String(breakTime).trim() : undefined,
        exitTime: exitTime ? String(exitTime).trim() : undefined,
        preferredWeekdayOff: pref1,
        secondPreferredWeekdayOff:
          rawPref2 !== null && !Number.isNaN(rawPref2) && rawPref2 !== pref1 ? rawPref2 : null
      });
    }

    if (!updated) {
      return NextResponse.json(
        { error: 'Colaborador não encontrado.' },
        { status: 404 }
      );
    }

    let updatedShifts: ShiftEntry[] | undefined = undefined;
    let nextMonthShifts: ShiftEntry[] | undefined = undefined;

    const clientLeaves: ShiftEntry[] = Array.isArray(body.existingLeaves)
      ? body.existingLeaves.filter(
          (s: any) => s && s.employeeId === updated!.id && s.date && isAbsenceStatus(s.status)
        )
      : [];

    if (shouldApplyToSchedule) {
      const existingMonthShifts = await getShiftsForMonth(
        targetYear,
        targetMonth,
        updated.storeId
      );
      const leaveByDate = new Map<string, ShiftEntry>();
      for (const s of existingMonthShifts) {
        if (s.employeeId === updated.id && isAbsenceStatus(s.status)) {
          leaveByDate.set(s.date, s);
        }
      }
      for (const s of clientLeaves) {
        if (s.date.startsWith(`${monthKey}-`)) {
          leaveByDate.set(s.date, s);
        }
      }

      updatedShifts = generateCLTSchedule({
        year: targetYear,
        month: targetMonth,
        employees: [updated],
        existingShifts: Array.from(leaveByDate.values())
      });
      await saveBatchShifts(updatedShifts);

      // Também atualizar o mês seguinte para manter continuidade ao avançar o calendário
      const existingNextShifts = await getShiftsForMonth(nextYear, nextMonth, updated.storeId);
      const nextLeaveByDate = new Map<string, ShiftEntry>();
      for (const s of existingNextShifts) {
        if (s.employeeId === updated.id && isAbsenceStatus(s.status)) {
          nextLeaveByDate.set(s.date, s);
        }
      }
      for (const s of clientLeaves) {
        if (s.date.startsWith(`${nextMonthKey}-`)) {
          nextLeaveByDate.set(s.date, s);
        }
      }

      nextMonthShifts = generateCLTSchedule({
        year: nextYear,
        month: nextMonth,
        employees: [updated],
        existingShifts: Array.from(nextLeaveByDate.values())
      });
      await saveBatchShifts(nextMonthShifts);

      const auditLog = appendAuditLog({
        actorEmail: auth.user.email,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        storeId: updated.storeId || null,
        action: 'EMPLOYEE_UPDATE',
        entityName: updated.name,
        summary: `Editou colaborador "${updated.name}" (${updated.matricula}) • ${updated.role || 'Sem cargo'}${updated.workSector ? ` • ${updated.workSector}` : ''} • ${updated.entryTime}–${updated.exitTime} (escala atualizada)`
      });

      const cloudSaved = await syncCloudAfterWrite({ syncCore: true, shiftMonths: [monthKey, nextMonthKey], syncAudit: true });
      if (isCloudSyncEnabled() && !cloudSaved) {
        return NextResponse.json(
          { error: 'Não foi possível confirmar a atualização no banco de dados. Tente novamente.' },
          { status: 503 }
        );
      }

      return NextResponse.json({
        success: true,
        employee: updated,
        updatedShifts,
        nextMonthShifts,
        nextYear,
        nextMonth,
        auditLog
      });
    } else {
      const auditLog = appendAuditLog({
        actorEmail: auth.user.email,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        storeId: updated.storeId || null,
        action: 'EMPLOYEE_UPDATE',
        entityName: updated.name,
        summary: `Editou colaborador "${updated.name}" (${updated.matricula}) • ${updated.role || 'Sem cargo'}${updated.workSector ? ` • ${updated.workSector}` : ''} • ${updated.entryTime}–${updated.exitTime}`
      });

      const cloudSaved = await syncCloudAfterWrite({ syncCore: true, syncAudit: true });
      if (isCloudSyncEnabled() && !cloudSaved) {
        return NextResponse.json(
          { error: 'Não foi possível confirmar a atualização no banco de dados. Tente novamente.' },
          { status: 503 }
        );
      }

      return NextResponse.json({
        success: true,
        employee: updated,
        updatedShifts,
        nextMonthShifts,
        nextYear,
        nextMonth,
        auditLog
      });
    }
  } catch (error) {
    console.error('Erro na rota PUT /api/employees:', error);
    return NextResponse.json({ error: 'Erro ao atualizar colaborador' }, { status: 500 });
  }
}
