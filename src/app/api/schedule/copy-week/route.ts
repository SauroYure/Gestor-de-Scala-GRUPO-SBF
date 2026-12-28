import { NextRequest, NextResponse } from 'next/server';
import { getEmployees, getShiftsForMonth, saveBatchShifts } from '@/lib/dbService';
import { copyWeekSchedule } from '@/lib/scheduleEngine';
import { validateCLTCompliance } from '@/lib/cltValidator';
import { EmployeeInfo, ShiftEntry } from '@/lib/types';
import { requireSession, resolveAuthorizedStoreId } from '@/lib/auth';
import { ensureCloudHydrated, syncCloudAfterWrite, getCloudSyncStatus, appendAuditLog } from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const now = new Date();
    const year = parseInt(body.year || String(now.getFullYear()), 10);
    const month = parseInt(body.month || String(now.getMonth() + 1), 10);
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    await ensureCloudHydrated({ targetMonth: monthKey, force: true, loadAudit: true });
    const storeId = resolveAuthorizedStoreId(auth.user, body.storeId);
    const departmentId = body.departmentId || undefined;
    const sourceWeekIndex = parseInt(String(body.sourceWeekIndex ?? 0), 10);
    const targetWeekIndices: number[] | undefined = Array.isArray(body.targetWeekIndices)
      ? body.targetWeekIndices.map((n: any) => parseInt(String(n), 10)).filter((n: number) => !Number.isNaN(n))
      : undefined;
    const copyScope: 'full' | 'weekdays' = body.copyScope === 'weekdays' ? 'weekdays' : 'full';

    const serverEmployees = await getEmployees(storeId, departmentId);
    const hasCloud = getCloudSyncStatus().available;
    const clientEmployees: EmployeeInfo[] =
      !hasCloud && Array.isArray(body.clientEmployees) && body.clientEmployees.length > 0
        ? body.clientEmployees.filter(
            (e: any) =>
              e &&
              e.id &&
              (!storeId || !e.storeId || e.storeId === storeId) &&
              (!departmentId || e.departmentId === departmentId)
          )
        : [];
    const employees = clientEmployees.length > 0 ? clientEmployees : serverEmployees;

    if (employees.length === 0) {
      return NextResponse.json(
        { error: 'Nenhum colaborador encontrado para copiar a semana.' },
        { status: 400 }
      );
    }

    const serverExistingShifts = await getShiftsForMonth(year, month, storeId, departmentId);
    const existingByKey = new Map<string, ShiftEntry>();
    for (const s of serverExistingShifts) {
      existingByKey.set(`${s.employeeId}_${s.date}`, s);
    }
    if (!hasCloud && Array.isArray(body.clientShifts)) {
      const empIdSet = new Set(employees.map((e) => e.id));
      for (const s of body.clientShifts as ShiftEntry[]) {
        if (!s?.employeeId || !s?.date || !empIdSet.has(s.employeeId)) continue;
        existingByKey.set(`${s.employeeId}_${s.date}`, s);
      }
    }
    const existingShifts = Array.from(existingByKey.values());

    const updatedShifts = copyWeekSchedule({
      year,
      month,
      employees,
      existingShifts,
      sourceWeekIndex,
      targetWeekIndices,
      copyScope
    });

    await saveBatchShifts(updatedShifts);
    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: storeId || null,
      action: 'COPY_WEEK',
      entityName: `Copiar Semana (${monthKey})`,
      summary: `Copiou semana ${sourceWeekIndex + 1} (${copyScope === 'weekdays' ? 'Seg–Sex' : 'Seg–Dom'}) em ${monthKey} para ${employees.length} colaborador(es)`,
      details: { year, month, sourceWeekIndex, copyScope, departmentId: departmentId || null }
    });
    const cloudSaved = await syncCloudAfterWrite({ syncCore: false, shiftMonths: [monthKey], syncAudit: true });

    const complianceReport = validateCLTCompliance(employees, updatedShifts, {
      checkStoreCoverage: !departmentId
    });

    return NextResponse.json({
      success: true,
      message:
        copyScope === 'weekdays'
          ? 'Padrão de Segunda a Sexta copiado para as semanas do mês sem infrações CLT!'
          : 'Semana copiada com sucesso para as demais semanas do mês sem infrações CLT!',
      year,
      month,
      shifts: updatedShifts,
      complianceReport,
      cloudSaved,
      auditLog
    });
  } catch (error) {
    console.error('Erro na rota POST /api/schedule/copy-week:', error);
    return NextResponse.json(
      { error: 'Erro ao copiar semana da escala.' },
      { status: 500 }
    );
  }
}
