import {
  ShiftEntry,
  EmployeeInfo,
  CLTComplianceReport,
  CLTContinuousWorkViolation,
  CLTSundayViolation,
  CLTCompensatoryOffViolation,
  CLTFiveTwoViolation,
  StoreCoverageViolation
} from './types';
import { getStoreClosedHoliday } from './holidays';
import { parseISO, getDay, startOfWeek, endOfWeek, format } from 'date-fns';

export interface ValidateCLTOptions {
  /**
   * Quando true (padrão), valida também cobertura diária da loja (abertura obrigatória todos os dias,
   * exceto Natal 25/12 e Ano Novo 01/01). Desative ao validar um único colaborador isoladamente.
   */
  checkStoreCoverage?: boolean;
}

/**
 * Validador oficial de regras trabalhistas da CLT exclusivamente para o regime de Escala 5x2,
 * incluindo abertura diária obrigatória da loja (exceto Natal 25/12 e Ano Novo 01/01).
 */
export function validateCLTCompliance(
  employees: EmployeeInfo[],
  shifts: ShiftEntry[],
  options: ValidateCLTOptions = {}
): CLTComplianceReport {
  const { checkStoreCoverage = true } = options;

  const continuousWorkViolations: CLTContinuousWorkViolation[] = [];
  const sundayViolations: CLTSundayViolation[] = [];
  const compensatoryOffViolations: CLTCompensatoryOffViolation[] = [];
  const fiveTwoViolations: CLTFiveTwoViolation[] = [];
  const storeCoverageViolations: StoreCoverageViolation[] = [];

  // Agrupar shifts por funcionário
  const shiftsByEmployee = new Map<string, ShiftEntry[]>();
  const employeeMap = new Map<string, EmployeeInfo>();
  for (const emp of employees) {
    employeeMap.set(emp.id, emp);
  }
  for (const shift of shifts) {
    if (!employeeMap.has(shift.employeeId)) continue;
    if (!shiftsByEmployee.has(shift.employeeId)) {
      shiftsByEmployee.set(shift.employeeId, []);
    }
    shiftsByEmployee.get(shift.employeeId)!.push(shift);
  }

  const MAX_STREAK_ALLOWED = 5;

  for (const emp of employees) {
    const empShifts = shiftsByEmployee.get(emp.id) || [];
    // Ordenar por data cronológica
    empShifts.sort((a, b) => a.date.localeCompare(b.date));

    // 1. Validação de Dias Consecutivos (Máximo 5 dias contínuos no regime 5x2)
    let workStreak = 0;
    let streakStartDate = '';

    for (const shift of empShifts) {
      if (shift.status === 'TRABALHO') {
        if (workStreak === 0) {
          streakStartDate = shift.date;
        }
        workStreak++;

        if (workStreak > MAX_STREAK_ALLOWED) {
          continuousWorkViolations.push({
            employeeId: emp.id,
            employeeName: emp.name,
            regime: '5x2',
            startDate: streakStartDate,
            endDate: shift.date,
            consecutiveDays: workStreak,
            message: `O colaborador em regime 5x2 trabalhou ${workStreak} dias contínuos sem folga (de ${streakStartDate} a ${shift.date}). No regime 5x2, é proibido ultrapassar o 5º dia consecutivo de trabalho.`
          });
        }
      } else {
        // Folga, Folga Domingo, Férias ou Atestado encerram a sequência de trabalho
        workStreak = 0;
        streakStartDate = '';
      }
    }

    // 2. Validação da Regra dos Domingos (Máximo 2 domingos trabalhados seguidos)
    let consecutiveSundays = 0;
    const trackedSundayDates: string[] = [];

    for (const shift of empShifts) {
      const dateObj = parseISO(shift.date);
      const isSunday = getDay(dateObj) === 0;

      if (isSunday) {
        if (shift.status === 'TRABALHO') {
          consecutiveSundays++;
          trackedSundayDates.push(shift.date);

          if (consecutiveSundays >= 3) {
            sundayViolations.push({
              employeeId: emp.id,
              employeeName: emp.name,
              consecutiveSundaysWorked: consecutiveSundays,
              sundaysDates: [...trackedSundayDates],
              message: `O colaborador trabalhou ${consecutiveSundays} domingos seguidos (${trackedSundayDates.slice(-3).join(', ')}). A cada no máximo 2 domingos trabalhados, o 3º DEVE ser obrigatoriamente Folga de Domingo (FD).`
            });
          }
        } else {
          // Domingo com FOLGA, FOLGA_DOMINGO, FERIAS ou ATESTADO zera a contagem
          consecutiveSundays = 0;
          trackedSundayDates.length = 0;
        }
      }
    }

    // 3. Validação Semanal 5x2 (Cada semana completa deve possuir EXATAMENTE 2 folgas, já contando o domingo)
    const weeksMap = new Map<string, ShiftEntry[]>();
    for (const shift of empShifts) {
      const dateObj = parseISO(shift.date);
      const weekStartStr = format(startOfWeek(dateObj, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      if (!weeksMap.has(weekStartStr)) {
        weeksMap.set(weekStartStr, []);
      }
      weeksMap.get(weekStartStr)!.push(shift);
    }

    for (const [weekStartStr, weekShifts] of weeksMap.entries()) {
      const weekEndStr = format(endOfWeek(parseISO(weekStartStr), { weekStartsOn: 1 }), 'yyyy-MM-dd');
      const weekRange = `${weekStartStr} a ${weekEndStr}`;

      const hasLeave = weekShifts.some(
        (s) => s.status === 'FERIAS' || s.status === 'ATESTADO' || s.status === 'AFASTAMENTO'
      );
      const offDaysCount = weekShifts.filter(
        (s) =>
          s.status === 'FOLGA' ||
          s.status === 'FOLGA_DOMINGO' ||
          s.status === 'FERIAS' ||
          s.status === 'ATESTADO' ||
          s.status === 'AFASTAMENTO'
      ).length;

      const requiredOffDays = weekShifts.length === 7 ? 2 : weekShifts.length === 6 ? 1 : 0;
      if (requiredOffDays > 0 && offDaysCount < requiredOffDays) {
        fiveTwoViolations.push({
          employeeId: emp.id,
          employeeName: emp.name,
          weekRange,
          offDaysCount,
          message: `O colaborador em regime 5x2 teve apenas ${offDaysCount} folga(s) na semana de ${weekRange}. O regime 5x2 exige obrigatoriamente 2 dias de folga por semana completa (máximo 5 dias trabalhados).`
        });
      }

      if (weekShifts.length === 7 && !hasLeave && offDaysCount > 2) {
        fiveTwoViolations.push({
          employeeId: emp.id,
          employeeName: emp.name,
          weekRange,
          offDaysCount,
          message: `O colaborador em regime 5x2 ficou com ${offDaysCount} folgas na semana de ${weekRange}. Na escala 5x2 devem existir exatamente 2 folgas por semana (já contando o domingo/feriado) e 5 dias trabalhados.`
        });
      }
    }
  }

  // 4. Validação de Abertura Diária Obrigatória e Feriados Fechados (Natal 25/12 e Ano Novo 01/01)
  if (employees.length > 0 && shifts.length > 0) {
    const shiftsByDate = new Map<string, ShiftEntry[]>();
    for (const shift of shifts) {
      if (!employeeMap.has(shift.employeeId)) continue;
      if (!shiftsByDate.has(shift.date)) {
        shiftsByDate.set(shift.date, []);
      }
      shiftsByDate.get(shift.date)!.push(shift);
    }

    const sortedDates = Array.from(shiftsByDate.keys()).sort();
    for (const dateStr of sortedDates) {
      const dateShifts = shiftsByDate.get(dateStr)!;
      const closedHoliday = getStoreClosedHoliday(dateStr);

      if (closedHoliday) {
        // Loja FECHADA no Natal (25/12) e Ano Novo (01/01): ninguém deve estar escalado como TRABALHO
        for (const s of dateShifts) {
          if (s.status === 'TRABALHO') {
            const emp = employeeMap.get(s.employeeId);
            storeCoverageViolations.push({
              date: dateStr,
              type: 'WORK_ON_CLOSED_HOLIDAY',
              employeeId: s.employeeId,
              employeeName: emp?.name || s.employeeId,
              message: `${emp?.name || 'Colaborador'} está escalado para trabalhar em ${dateStr} (${closedHoliday.name}), mas a loja permanece fechada no Natal (25/12) e Ano Novo (01/01).`
            });
          }
        }
      } else if (checkStoreCoverage) {
        // Todos os demais dias do ano: a loja DEVE abrir (ao menos 1 colaborador trabalhando)
        const workingCount = dateShifts.filter((s) => s.status === 'TRABALHO').length;
        if (workingCount === 0) {
          storeCoverageViolations.push({
            date: dateStr,
            type: 'STORE_UNSTAFFED',
            message:
              employees.length < 2
                ? `Nenhum colaborador trabalhando em ${dateStr}. A loja deve abrir todos os dias (exceto Natal e Ano Novo); cadastre ao menos 2 colaboradores para cobrir todos os dias no regime 5x2.`
                : `Loja sem cobertura em ${dateStr}: nenhum colaborador escalado para trabalhar. A loja deve abrir todos os dias (exceto Natal e Ano Novo).`
          });
        }
      }
    }
  }

  const totalViolations =
    continuousWorkViolations.length +
    sundayViolations.length +
    compensatoryOffViolations.length +
    fiveTwoViolations.length +
    storeCoverageViolations.length;

  const score = totalViolations === 0 ? 100 : Math.max(0, 100 - totalViolations * 15);

  return {
    isCompliant: totalViolations === 0,
    totalEmployeesChecked: employees.length,
    continuousWorkViolations,
    sundayViolations,
    compensatoryOffViolations,
    fiveTwoViolations,
    storeCoverageViolations,
    summary: {
      totalViolations,
      score
    }
  };
}
