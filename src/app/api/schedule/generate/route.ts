import { NextRequest, NextResponse } from 'next/server';
import { getEmployees, getShiftsForMonth, saveBatchShifts } from '@/lib/dbService';
import { generateCLTSchedule } from '@/lib/scheduleEngine';
import { validateCLTCompliance } from '@/lib/cltValidator';
import { requireSession, resolveAuthorizedStoreId } from '@/lib/auth';
import { ensureCloudHydrated, syncCloudAfterWrite } from '@/lib/fileStorage';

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
    await ensureCloudHydrated({ targetMonth: monthKey, force: true });
    const storeId = resolveAuthorizedStoreId(auth.user, body.storeId);
    const departmentId = body.departmentId || undefined;

    const employees = await getEmployees(storeId, departmentId);
    if (employees.length === 0) {
      return NextResponse.json(
        { error: 'Nenhum colaborador encontrado para gerar a escala nesta filial/setor' },
        { status: 400 }
      );
    }

    // Buscar turnos existentes para preservar FÉRIAS ou ATESTADO já agendados
    const existingShifts = await getShiftsForMonth(year, month, storeId, departmentId);

    // Gerar escala 100% aderente à CLT 5x2
    const generatedShifts = generateCLTSchedule({
      year,
      month,
      employees,
      existingShifts
    });

    // Salvar no banco ou arquivo local + nuvem Vercel Storage
    await saveBatchShifts(generatedShifts);
    const cloudSaved = await syncCloudAfterWrite({ syncCore: false, shiftMonths: [monthKey] });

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
      cloudSaved
    });
  } catch (error) {
    console.error('Erro na rota POST /api/schedule/generate:', error);
    return NextResponse.json(
      { error: 'Erro ao gerar escala automática' },
      { status: 500 }
    );
  }
}
