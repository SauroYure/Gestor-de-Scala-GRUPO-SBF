import { NextRequest, NextResponse } from 'next/server';
import { getShiftsForMonth, getEmployees, saveOrUpdateShift, saveBatchShifts } from '@/lib/dbService';
import { validateCLTCompliance } from '@/lib/cltValidator';
import { ShiftEntry, ShiftStatus } from '@/lib/types';
import { requireSession, resolveAuthorizedStoreId } from '@/lib/auth';
import { ensureCloudHydrated, syncCloudAfterWrite, getCloudSyncStatus } from '@/lib/fileStorage';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function expandDateRange(startDate: string, endDate: string): string[] {
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  const dates: string[] = [];
  const DAY_MS = 86400000;
  const maxDays = 366;
  for (let ts = startUtc, count = 0; ts <= endUtc && count < maxDays; ts += DAY_MS, count++) {
    const dt = new Date(ts);
    const yyyy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    dates.push(`${yyyy}-${mm}-${dd}`);
  }
  return dates;
}

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const now = new Date();
    const year = parseInt(searchParams.get('year') || String(now.getFullYear()), 10);
    const month = parseInt(searchParams.get('month') || String(now.getMonth() + 1), 10);
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    await ensureCloudHydrated({ targetMonth: monthKey });
    const storeId = resolveAuthorizedStoreId(auth.user, searchParams.get('storeId'));
    const departmentId = searchParams.get('departmentId') || undefined;

    const allStoreEmployees = await getEmployees(storeId);
    const allStoreShifts = await getShiftsForMonth(year, month, storeId);
    const employees = departmentId
      ? allStoreEmployees.filter((e) => e.departmentId === departmentId)
      : allStoreEmployees;
    const empIdsSet = new Set(employees.map((e) => e.id));
    const shifts = departmentId
      ? allStoreShifts.filter((s) => empIdsSet.has(s.employeeId))
      : allStoreShifts;

    // Quando filtrado por um único setor/time (ex.: VM ou Estoque), valida CLT individual dos colaboradores
    // do time sem acusar falso-positivo de "loja fechada" (pois a abertura diária é garantida pela loja toda).
    const complianceReport = validateCLTCompliance(employees, shifts, {
      checkStoreCoverage: !departmentId
    });

    const res = NextResponse.json({
      year,
      month,
      storeId,
      departmentId,
      employees,
      allStoreEmployees,
      shifts,
      complianceReport,
      cloudPersistent: getCloudSyncStatus().available
    });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (error) {
    console.error('Erro na rota GET /api/schedule:', error);
    return NextResponse.json(
      { error: 'Erro ao buscar dados da escala' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const {
      employeeId,
      date,
      startDate,
      endDate,
      status,
      notes,
      entryTime,
      breakTime,
      exitTime,
      workSector,
      year,
      month,
      storeId,
      departmentId
    } = body;

    const effectiveStart = typeof startDate === 'string' && ISO_DATE_RE.test(startDate) ? startDate : date;
    const effectiveEnd = typeof endDate === 'string' && ISO_DATE_RE.test(endDate) ? endDate : effectiveStart;

    if (!employeeId || !effectiveStart || !status) {
      return NextResponse.json(
        { error: 'Parâmetros employeeId, date e status são obrigatórios' },
        { status: 400 }
      );
    }

    if (!ISO_DATE_RE.test(String(effectiveStart)) || !ISO_DATE_RE.test(String(effectiveEnd))) {
      return NextResponse.json(
        { error: 'Formato de data inválido. Use AAAA-MM-DD.' },
        { status: 400 }
      );
    }

    if (String(effectiveEnd) < String(effectiveStart)) {
      return NextResponse.json(
        { error: 'A data de fim não pode ser anterior à data de início.' },
        { status: 400 }
      );
    }

    const datesToUpdate = expandDateRange(String(effectiveStart), String(effectiveEnd));
    if (datesToUpdate.length === 0) {
      return NextResponse.json(
        { error: 'Período de datas inválido.' },
        { status: 400 }
      );
    }

    const shiftMonths = Array.from(new Set(datesToUpdate.map((d) => d.slice(0, 7))));
    await ensureCloudHydrated({ targetMonth: shiftMonths[0], force: true });
    for (let i = 1; i < shiftMonths.length; i++) {
      await ensureCloudHydrated({ targetMonth: shiftMonths[i] });
    }

    const authorizedStoreId = resolveAuthorizedStoreId(auth.user, storeId);

    if (auth.user.role !== 'SUPER_ADMIN') {
      const allEmployees = await getEmployees();
      const targetEmp = allEmployees.find((e) => e.id === employeeId);
      if (targetEmp && targetEmp.storeId && targetEmp.storeId !== authorizedStoreId) {
        return NextResponse.json(
          { error: 'Você só pode alterar turnos de colaboradores da sua própria loja.' },
          { status: 403 }
        );
      }
    }

    const customHours =
      status === 'TRABALHO'
        ? {
            entryTime: typeof entryTime === 'string' && entryTime.trim() ? entryTime.trim() : null,
            breakTime: typeof breakTime === 'string' && breakTime.trim() ? breakTime.trim() : null,
            exitTime: typeof exitTime === 'string' && exitTime.trim() ? exitTime.trim() : null,
            workSector: typeof workSector === 'string' && workSector.trim() ? workSector.trim() : null
          }
        : { entryTime: null, breakTime: null, exitTime: null, workSector: null };

    let updatedShifts: ShiftEntry[] = [];
    if (datesToUpdate.length === 1) {
      const updatedShift = await saveOrUpdateShift(
        employeeId,
        datesToUpdate[0],
        status as ShiftStatus,
        notes,
        customHours
      );
      updatedShifts = [updatedShift];
    } else {
      const batchEntries: ShiftEntry[] = datesToUpdate.map((d) => ({
        employeeId,
        date: d,
        status: status as ShiftStatus,
        notes: notes ?? null,
        entryTime: customHours.entryTime,
        breakTime: customHours.breakTime,
        exitTime: customHours.exitTime,
        workSector: customHours.workSector
      }));
      await saveBatchShifts(batchEntries);
      updatedShifts = batchEntries;
    }

    const cloudSaved = await syncCloudAfterWrite({ syncCore: false, shiftMonths });

    let complianceReport = null;
    if (year && month) {
      const employees = await getEmployees(authorizedStoreId, departmentId);
      const shifts = await getShiftsForMonth(year, month, authorizedStoreId, departmentId);
      complianceReport = validateCLTCompliance(employees, shifts, {
        checkStoreCoverage: !departmentId
      });
    }

    return NextResponse.json({
      success: true,
      shift: updatedShifts[0],
      updatedShifts,
      complianceReport,
      cloudSaved
    });
  } catch (error) {
    console.error('Erro na rota POST /api/schedule:', error);
    return NextResponse.json(
      { error: 'Erro ao atualizar turno da escala' },
      { status: 500 }
    );
  }
}
