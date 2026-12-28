import { NextRequest, NextResponse } from 'next/server';
import { getEmployees, getShiftsForMonth, saveBatchShifts } from '@/lib/dbService';
import { generateCLTSchedule } from '@/lib/scheduleEngine';
import { validateCLTCompliance } from '@/lib/cltValidator';
import { EmployeeInfo, ShiftEntry, isAbsenceStatus } from '@/lib/types';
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
        { error: 'Nenhum colaborador encontrado para gerar a escala nesta filial/setor' },
        { status: 400 }
      );
    }

    // Buscar turnos existentes para preservar FÉRIAS, ATESTADO ou AFASTAMENTO já agendados
    const serverExistingShifts = await getShiftsForMonth(year, month, storeId, departmentId);
    const existingByKey = new Map<string, ShiftEntry>();
    for (const s of serverExistingShifts) {
      existingByKey.set(`${s.employeeId}_${s.date}`, s);
    }
    if (!hasCloud && Array.isArray(body.clientShifts)) {
      const empIdSet = new Set(employees.map((e) => e.id));
      for (const s of body.clientShifts as ShiftEntry[]) {
        if (!s?.employeeId || !s?.date || !empIdSet.has(s.employeeId)) continue;
        if (isAbsenceStatus(s.status)) {
          existingByKey.set(`${s.employeeId}_${s.date}`, s);
        }
      }
    }
    const existingShifts = Array.from(existingByKey.values());

    // Gerar escala 100% aderente à CLT 5x2
    const generatedShifts = generateCLTSchedule({
      year,
      month,
      employees,
      existingShifts
    });

    // Salvar no banco ou arquivo local + nuvem Vercel Storage
    await saveBatchShifts(generatedShifts);
    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: storeId || null,
      action: 'SCHEDULE_GENERATE',
      entityName: `Escala ${monthKey}`,
      summary: `Gerou escala automática 5x2 para ${monthKey} (${employees.length} colaborador(es)${departmentId ? ' no time filtrado' : ' na loja'})`,
      details: { year, month, departmentId: departmentId || null, employeesCount: employees.length }
    });
    const cloudSaved = await syncCloudAfterWrite({ syncCore: false, shiftMonths: [monthKey], syncAudit: true });

    // Validar conformidade legal (cobertura da loja inteira quando sem filtro de setor)
    const complianceReport = validateCLTCompliance(employees, generatedShifts, {
      checkStoreCoverage: !departmentId
    });

    return NextResponse.json({
      success: true,
      message: `Escala 5x2 gerada com sucesso para ${employees.length} colaboradores`,
      year,
      month,
      shifts: generatedShifts,
      complianceReport,
      cloudSaved,
      auditLog
    });
  } catch (error) {
    console.error('Erro na rota POST /api/schedule/generate:', error);
    return NextResponse.json(
      { error: 'Erro ao gerar escala automática' },
      { status: 500 }
    );
  }
}
