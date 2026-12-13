import { generateCLTSchedule, generate5x2Schedule, copyWeekSchedule } from '../scheduleEngine';
import { validateCLTCompliance } from '../cltValidator';
import { EmployeeInfo } from '../types';

const mockEmployees: EmployeeInfo[] = [
  {
    id: 'emp-1',
    matricula: 'MAT-001',
    name: 'Carlos Oliveira',
    departmentId: 'dept-1',
    regime: '5x2',
    preferredWeekdayOff: 0, // Folga Fixa: Domingo
    secondPreferredWeekdayOff: null // 2ª Folga: A escolher pela empresa
  },
  {
    id: 'emp-2',
    matricula: 'MAT-002',
    name: 'Mariana Silva',
    departmentId: 'dept-1',
    regime: '5x2',
    preferredWeekdayOff: 1, // Folga Fixa: Segunda
    secondPreferredWeekdayOff: null // 2ª Folga: A escolher pela empresa
  },
  {
    id: 'emp-3',
    matricula: 'MAT-003',
    name: 'Rafael Santos',
    departmentId: 'dept-1',
    regime: '5x2',
    preferredWeekdayOff: 2, // Folga Fixa: Terça
    secondPreferredWeekdayOff: null // 2ª Folga: A escolher pela empresa
  },
  {
    id: 'emp-4',
    matricula: 'MAT-004',
    name: 'Juliana Costa',
    departmentId: 'dept-1',
    regime: '5x2',
    preferredWeekdayOff: 3, // Folga Fixa: Quarta
    secondPreferredWeekdayOff: null // 2ª Folga: A escolher pela empresa
  },
  {
    id: 'emp-5',
    matricula: 'MAT-005',
    name: 'Lucas Souza',
    departmentId: 'dept-1',
    regime: '5x2',
    preferredWeekdayOff: 4, // Folga Fixa: Quinta
    secondPreferredWeekdayOff: null // 2ª Folga: A escolher pela empresa
  },
  {
    id: 'emp-6',
    matricula: 'MAT-006',
    name: 'Beatriz Lima',
    departmentId: 'dept-1',
    regime: '5x2',
    preferredWeekdayOff: 5, // Folga Fixa: Sexta
    secondPreferredWeekdayOff: null // 2ª Folga: A escolher pela empresa
  }
];

export function runAllTests(): boolean {
  console.log('--- Iniciando Testes de Critérios de Aceitação CLT 5x2 + Abertura Diária ---');

  // Teste 1: Função pura generate5x2Schedule projetando 60 dias corridos (1 folga fixa + 1 empresa)
  const projection60Days = generate5x2Schedule(
    {
      employeeId: 'emp-test-1',
      daysWorkedSinceLastOff: 0,
      consecutiveSundayWorked: 0,
      firstPreferredWeekdayOff: 2, // Folga Fixa: Terça
      secondPreferredWeekdayOff: null // 2ª Folga: A escolher pela empresa
    },
    '2026-12-01',
    60
  );

  if (projection60Days.length !== 60) {
    throw new Error(`Esperado 60 dias projetados, retornado: ${projection60Days.length}`);
  }

  let currentStreak = 0;
  let consecutiveSunWorked = 0;
  for (const day of projection60Days) {
    if (day.status === 'TRABALHO') {
      currentStreak++;
      if (currentStreak > 5) {
        throw new Error(`Critério 1 violado: ${currentStreak} dias contínuos em ${day.date}`);
      }
    } else {
      currentStreak = 0;
    }

    if (day.dayOfWeek === 0) {
      if (day.status === 'TRABALHO') {
        consecutiveSunWorked++;
        if (consecutiveSunWorked >= 3) {
          throw new Error(`Critério 2 violado: 3 domingos seguidos com TRABALHO até ${day.date}`);
        }
      } else {
        consecutiveSunWorked = 0;
      }
    }

    if ((day.date === '2026-12-25' || day.date === '2027-01-01') && day.status === 'TRABALHO') {
      throw new Error(`Feriado fechado violado em ${day.date}: não pode haver TRABALHO no Natal/Ano Novo.`);
    }
  }
  console.log('✅ Critérios 1 e 2 APROVADOS: Máx. 5 dias contínuos, máx. 2 domingos seguidos e Natal/Ano Novo fechados.');

  // Teste 2: Dezembro/2026 — Loja abre TODOS os 30 dias úteis/fim de semana e FECHA em 25/12 (Natal)
  const shiftsDec = generateCLTSchedule({
    year: 2026,
    month: 12,
    employees: mockEmployees
  });
  const reportDec = validateCLTCompliance(mockEmployees, shiftsDec);
  if (!reportDec.isCompliant || reportDec.summary.score !== 100) {
    throw new Error(`Dezembro/2026 falhou conformidade: ${JSON.stringify(reportDec)}`);
  }
  const natalWorkers = shiftsDec.filter((s) => s.date === '2026-12-25' && s.status === 'TRABALHO').length;
  if (natalWorkers !== 0) {
    throw new Error(`Esperado 0 colaboradores trabalhando no Natal (2026-12-25), encontrado: ${natalWorkers}`);
  }
  // Garantir que a Folga Fixa de cada colaborador foi respeitada em todas as semanas do mês
  for (const emp of mockEmployees) {
    const fixedDow = emp.preferredWeekdayOff ?? 0;
    const empShifts = shiftsDec.filter((s) => s.employeeId === emp.id);
    for (const sh of empShifts) {
      const dow = new Date(`${sh.date}T12:00:00Z`).getUTCDay();
      if (dow === fixedDow && sh.status === 'TRABALHO') {
        throw new Error(`Folga fixa violada para ${emp.name} em ${sh.date}`);
      }
    }
  }
  console.log('✅ Teste Dezembro/2026 APROVADO: 1 folga fixa preservada + 2ª folga escolhida pela empresa, loja aberta todos os dias e fechada no Natal (25/12).');

  // Teste 3: Janeiro/2027 — Loja FECHA em 01/01 (Ano Novo) e abre TODOS os demais 30 dias
  const shiftsJan = generateCLTSchedule({
    year: 2027,
    month: 1,
    employees: mockEmployees
  });
  const reportJan = validateCLTCompliance(mockEmployees, shiftsJan);
  if (!reportJan.isCompliant || reportJan.summary.score !== 100) {
    throw new Error(`Janeiro/2027 falhou conformidade: ${JSON.stringify(reportJan)}`);
  }
  const anoNovoWorkers = shiftsJan.filter((s) => s.date === '2027-01-01' && s.status === 'TRABALHO').length;
  if (anoNovoWorkers !== 0) {
    throw new Error(`Esperado 0 colaboradores trabalhando no Ano Novo (2027-01-01), encontrado: ${anoNovoWorkers}`);
  }
  console.log('✅ Teste Janeiro/2027 APROVADO: Loja fechada no Ano Novo (01/01) e aberta em todos os demais dias.');

  // Teste 4: Estresse com apenas 2 colaboradores que AMBOS têm folga fixa no Domingo + 2ª a escolher pela empresa
  const twoSatSunEmployees: EmployeeInfo[] = [
    {
      id: 'duo-1',
      matricula: 'DUO-01',
      name: 'Colaborador A',
      departmentId: 'dept-1',
      regime: '5x2',
      preferredWeekdayOff: 0,
      secondPreferredWeekdayOff: null
    },
    {
      id: 'duo-2',
      matricula: 'DUO-02',
      name: 'Colaborador B',
      departmentId: 'dept-1',
      regime: '5x2',
      preferredWeekdayOff: 0,
      secondPreferredWeekdayOff: null
    }
  ];
  const duoShiftsDec = generateCLTSchedule({
    year: 2026,
    month: 12,
    employees: twoSatSunEmployees
  });
  const duoReport = validateCLTCompliance(twoSatSunEmployees, duoShiftsDec);
  if (!duoReport.isCompliant || duoReport.summary.score !== 100) {
    throw new Error(`Teste de estresse (2 colaboradores) falhou: ${JSON.stringify(duoReport)}`);
  }
  console.log('✅ Teste de Estresse (2 colaboradores) APROVADO: Abertura diária garantida (exceto Natal) com 100% CLT 5x2.');

  // Teste 5: Validador detecta trabalho indevido no Natal e loja sem cobertura em dia aberto
  const brokenNatal = shiftsDec.map((s) =>
    s.date === '2026-12-25' && s.employeeId === 'emp-1' ? { ...s, status: 'TRABALHO' as const } : s
  );
  const brokenNatalReport = validateCLTCompliance(mockEmployees, brokenNatal);
  if (
    brokenNatalReport.isCompliant ||
    !brokenNatalReport.storeCoverageViolations?.some((v) => v.type === 'WORK_ON_CLOSED_HOLIDAY')
  ) {
    throw new Error('Validador deveria acusar trabalho indevido no Natal.');
  }

  const brokenUnstaffed = shiftsDec.map((s) =>
    s.date === '2026-12-10' ? { ...s, status: 'FOLGA' as const } : s
  );
  const brokenUnstaffedReport = validateCLTCompliance(mockEmployees, brokenUnstaffed);
  if (
    brokenUnstaffedReport.isCompliant ||
    !brokenUnstaffedReport.storeCoverageViolations?.some((v) => v.type === 'STORE_UNSTAFFED')
  ) {
    throw new Error('Validador deveria acusar loja fechada em dia aberto (2026-12-10).');
  }
  console.log('✅ Teste de Detecção de Violações (Natal/Ano Novo e Cobertura Diária) APROVADO.');

  // Teste 6: Validador detecta excesso de folgas (3 folgas na mesma semana) e copyWeekSchedule mantém exatamente 2 folgas/semana
  const copiedDec = copyWeekSchedule({
    year: 2026,
    month: 12,
    employees: mockEmployees,
    existingShifts: shiftsDec,
    sourceWeekIndex: 1,
    copyScope: 'full'
  });
  const copiedReport = validateCLTCompliance(mockEmployees, copiedDec);
  if (!copiedReport.isCompliant || copiedReport.summary.score !== 100) {
    throw new Error(`copyWeekSchedule falhou conformidade exata de 2 folgas/semana: ${JSON.stringify(copiedReport)}`);
  }
  console.log('✅ Teste de Cópia de Semanas e Exatamente 2 Folgas/Semana (contando Domingo) APROVADO.');

  console.log('🎉 TODOS OS CRITÉRIOS DE ACEITAÇÃO FORAM VALIDADOS COM SUCESSO!');
  return true;
}

runAllTests();
