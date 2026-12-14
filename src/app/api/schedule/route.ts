import { NextRequest, NextResponse } from 'next/server';
import { getShiftsForMonth, getEmployees, saveOrUpdateShift } from '@/lib/dbService';
import { validateCLTCompliance } from '@/lib/cltValidator';
import { ShiftStatus } from '@/lib/types';
import { requireSession, resolveAuthorizedStoreId } from '@/lib/auth';
import { ensureCloudHydrated, syncCloudAfterWrite, getCloudSyncStatus } from '@/lib/fileStorage';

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
    const { employeeId, date, status, notes, year, month, storeId, departmentId } = body;

    if (!employeeId || !date || !status) {
      return NextResponse.json(
        { error: 'Parâmetros employeeId, date e status são obrigatórios' },
        { status: 400 }
      );
    }

    const monthKey = String(date).slice(0, 7);
    await ensureCloudHydrated({ targetMonth: monthKey, force: true });

    const authorizedStoreId = resolveAuthorizedStoreId(auth.user, storeId);

    if (auth.user.role !== 'SUPER_ADMIN') {
      const storeEmployees = await getEmployees(authorizedStoreId);
      const belongsToStore = storeEmployees.some((e) => e.id === employeeId);
      if (!belongsToStore) {
        return NextResponse.json(
          { error: 'Você só pode alterar turnos de colaboradores da sua própria loja.' },
          { status: 403 }
        );
      }
    }

    const updatedShift = await saveOrUpdateShift(
      employeeId,
      date,
      status as ShiftStatus,
      notes
    );

    const cloudSaved = await syncCloudAfterWrite({ syncCore: false, shiftMonths: [monthKey] });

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
      shift: updatedShift,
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
