import { ShiftEntry, EmployeeInfo, ShiftStatus, isAbsenceStatus } from './types';
import { getStoreClosedHoliday, isStoreClosedHoliday } from './holidays';
import { validateCLTCompliance } from './cltValidator';
import {
  getDaysInMonth,
  format,
  parseISO,
  getDay,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSunday,
  addDays
} from 'date-fns';

export interface DayScheduleResult {
  date: string; // YYYY-MM-DD
  dayOfWeek: number; // 0 = Domingo, 1 = Segunda, ..., 6 = Sábado
  status: ShiftStatus;
  workDaysStreak: number;
}

export interface Schedule5x2Config {
  employeeId: string;
  daysWorkedSinceLastOff: number;
  consecutiveSundayWorked?: number;
  firstPreferredWeekdayOff?: number; // 1ª folga — FOLGA FIXA (0 = Domingo)
  secondPreferredWeekdayOff?: number | null; // 2ª folga — A escolher pela empresa (null = automática)
}

/**
 * Resolve dois dias de folga distintos na semana para a escala 5x2:
 * - 1ª folga: folga fixa do colaborador;
 * - 2ª folga: dia escolhido pela empresa (quando null/undefined, espaça em +3 dias para manter sequência <= 3).
 */
export function resolveTwoOffDays(preferred?: number, second?: number | null): [number, number] {
  const off1 = preferred !== undefined && preferred !== null ? preferred : 0; // Padrão: Domingo
  if (second !== undefined && second !== null && second !== off1) {
    return [off1, second];
  }
  const companyDynamicOff2 = (off1 + 3) % 7; // Espaçamento ideal (ex: Dom+Qua, Seg+Qui, Ter+Sex)
  return [off1, companyDynamicOff2];
}

/**
 * Função pura para gerar projeção contínua da escala 5x2 (5 dias trabalho, 2 folgas semanais),
 * respeitando fechamento obrigatório no Natal (25/12) e Ano Novo (01/01).
 */
export function generate5x2Schedule(
  config: Schedule5x2Config,
  startDate: Date | string,
  totalDays: number
): DayScheduleResult[] {
  const results: DayScheduleResult[] = [];
  const start = typeof startDate === 'string' ? parseISO(startDate) : startDate;

  let daysWorkedSinceLastOff = config.daysWorkedSinceLastOff || 0;
  let consecutiveSundayWorked = config.consecutiveSundayWorked || 0;
  const [off1, off2] = resolveTwoOffDays(
    config.firstPreferredWeekdayOff,
    config.secondPreferredWeekdayOff
  );

  for (let i = 0; i < totalDays; i++) {
    const currentDate = addDays(start, i);
    const dayOfWeek = getDay(currentDate);
    const dateStr = format(currentDate, 'yyyy-MM-dd');

    let status: ShiftStatus = 'TRABALHO';
    const closedHoliday = getStoreClosedHoliday(dateStr);
    const isScheduledOff = dayOfWeek === off1 || dayOfWeek === off2;

    if (closedHoliday) {
      status = dayOfWeek === 0 ? 'FOLGA_DOMINGO' : 'FOLGA';
      daysWorkedSinceLastOff = 0;
      if (dayOfWeek === 0) consecutiveSundayWorked = 0;
    } else if (dayOfWeek === 0) {
      if (isScheduledOff || consecutiveSundayWorked >= 2 || daysWorkedSinceLastOff >= 5) {
        status = 'FOLGA_DOMINGO';
        consecutiveSundayWorked = 0;
        daysWorkedSinceLastOff = 0;
      } else {
        status = 'TRABALHO';
        consecutiveSundayWorked++;
        daysWorkedSinceLastOff++;
      }
    } else {
      if (isScheduledOff || daysWorkedSinceLastOff >= 5) {
        status = 'FOLGA';
        daysWorkedSinceLastOff = 0;
      } else {
        status = 'TRABALHO';
        daysWorkedSinceLastOff++;
      }
    }

    results.push({
      date: dateStr,
      dayOfWeek,
      status,
      workDaysStreak: daysWorkedSinceLastOff
    });
  }

  return results;
}

export interface GenerateMonthScheduleOptions {
  year: number;
  month: number; // 1 to 12
  employees: EmployeeInfo[];
  existingShifts?: ShiftEntry[];
  initialStates?: Record<
    string,
    {
      currentWorkStreak: number;
      consecutiveSundaysWorked: number;
      lastOffDate?: string;
    }
  >;
}

/**
 * Valida se a lista de turnos de um único colaborador respeita todas as travas CLT 5x2,
 * levando em conta o estado inicial herdado do mês anterior (streak e domingos seguidos).
 */
function isSingleEmployeeScheduleValid(
  employee: EmployeeInfo,
  shifts: ShiftEntry[],
  initialWorkStreak: number,
  initialConsecutiveSundays: number
): boolean {
  const report = validateCLTCompliance([employee], shifts, { checkStoreCoverage: false });
  if (!report.isCompliant) return false;

  // Verificar continuidade do mês anterior (streak e domingos seguidos)
  const sorted = [...shifts].sort((a, b) => a.date.localeCompare(b.date));
  let streak = initialWorkStreak;
  let sunCount = initialConsecutiveSundays;

  for (const s of sorted) {
    const isSun = isSunday(parseISO(s.date));
    if (s.status === 'TRABALHO') {
      streak++;
      if (streak > 5) return false;
      if (isSun) {
        sunCount++;
        if (sunCount >= 3) return false;
      }
    } else {
      streak = 0;
      if (isSun) sunCount = 0;
    }
  }

  return true;
}

/**
 * Normaliza a escala mensal de um único colaborador para garantir EXATAMENTE 2 folgas
 * em toda semana completa de 7 dias (já contando Domingo FD e feriados fechados Natal/Ano Novo),
 * sem nunca ultrapassar 5 dias seguidos de trabalho nem 2 domingos seguidos.
 */
function enforceExactTwoOffDaysPerWeek(
  employee: EmployeeInfo,
  shifts: ShiftEntry[],
  weeks: { dates: string[]; inMonthDates: string[] }[],
  initialWorkStreak = 0,
  initialConsecutiveSundays = 0
): ShiftEntry[] {
  const list = shifts.map((s) => ({ ...s })).sort((a, b) => a.date.localeCompare(b.date));
  const byDate = new Map<string, number>();
  list.forEach((s, i) => byDate.set(s.date, i));

  const fixedDow = employee.preferredWeekdayOff ?? 0;

  const isPrefixValid = (upToDate?: string): boolean => {
    let streak = initialWorkStreak;
    let sunCount = initialConsecutiveSundays;
    for (const s of list) {
      if (upToDate && s.date > upToDate) break;
      const isSun = isSunday(parseISO(s.date));
      if (s.status === 'TRABALHO') {
        streak++;
        if (streak > 5) return false;
        if (isSun) {
          sunCount++;
          if (sunCount >= 3) return false;
        }
      } else {
        streak = 0;
        if (isSun) sunCount = 0;
      }
    }
    return true;
  };

  for (let wIdx = 0; wIdx < weeks.length; wIdx++) {
    const w = weeks[wIdx];
    const inMonth = w.inMonthDates;
    if (inMonth.length === 0) continue;

    const weekEntries = inMonth.map((d) => list[byDate.get(d)!]).filter(Boolean);
    const hasLeave = weekEntries.some((s) => isAbsenceStatus(s.status));
    if (hasLeave) continue;

    const lockedHolidayDates = new Set(inMonth.filter((d) => isStoreClosedHoliday(d)));
    const weekEndDate = inMonth[inMonth.length - 1];
    const currentOffs = weekEntries.filter((s) => s.status !== 'TRABALHO');

    if (inMonth.length === 7) {
      if (currentOffs.length === 2 && isPrefixValid(weekEndDate)) {
        continue;
      }

      // Calcular streak e domingos acumulados ANTES desta semana
      const weekStartDate = inMonth[0];
      let streakBefore = initialWorkStreak;
      let sunBefore = initialConsecutiveSundays;
      for (const s of list) {
        if (s.date >= weekStartDate) break;
        const isSun = isSunday(parseISO(s.date));
        if (s.status === 'TRABALHO') {
          streakBefore++;
          if (isSun) sunBefore++;
        } else {
          streakBefore = 0;
          if (isSun) sunBefore = 0;
        }
      }

      const mustRestSun = sunBefore >= 2;
      const sunDate = inMonth.find((d) => isSunday(parseISO(d))) || null;

      // Gerar todos os pares possíveis de EXATAMENTE 2 folgas nesta semana (sempre contendo feriados fechados)
      const pairs: [string, string][] = [];
      for (let i = 0; i < inMonth.length; i++) {
        for (let j = i + 1; j < inMonth.length; j++) {
          const dA = inMonth[i];
          const dB = inMonth[j];
          let includesAllHolidays = true;
          for (const h of lockedHolidayDates) {
            if (h !== dA && h !== dB) {
              includesAllHolidays = false;
              break;
            }
          }
          if (!includesAllHolidays) continue;
          if (mustRestSun && sunDate && dA !== sunDate && dB !== sunDate) continue;
          pairs.push([dA, dB]);
        }
      }

      const currentOffSet = new Set(currentOffs.map((s) => s.date));

      let bestPair: [string, string] | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      for (const [dA, dB] of pairs) {
        const pairSet = new Set([dA, dB]);
        let st = streakBefore;
        let sn = sunBefore;
        let valid = true;
        for (const d of inMonth) {
          const isSun = isSunday(parseISO(d));
          if (pairSet.has(d)) {
            st = 0;
            if (isSun) sn = 0;
          } else {
            st++;
            if (st > 5) {
              valid = false;
              break;
            }
            if (isSun) {
              sn++;
              if (sn >= 3) {
                valid = false;
                break;
              }
            }
          }
        }
        if (!valid) continue;

        // Pontuação: preferir manter folga fixa, manter dias já escolhidos, e terminar semana com streak baixo
        const keepsFixed =
          getDay(parseISO(dA)) === fixedDow || getDay(parseISO(dB)) === fixedDow ? 0 : 20;
        const keptExisting =
          (currentOffSet.has(dA) ? 0 : 8) + (currentOffSet.has(dB) ? 0 : 8);
        const endStreakCost = st >= 4 ? (st - 2) * 5 : st;
        const score = keepsFixed + keptExisting + endStreakCost;

        if (score < bestScore) {
          bestScore = score;
          bestPair = [dA, dB];
        }
      }

      // Se não houve par de 2 folgas válido (ex.: streakBefore === 5 na entrada da semana do Natal + 2 domingos seguidos),
      // recua para a semana anterior (wIdx - 1) e substitui 1 folga dela pelo Domingo (zerando streakBefore e sunBefore).
      if (!bestPair && wIdx > 0) {
        const prevInMonth = weeks[wIdx - 1].inMonthDates;
        const prevSun = prevInMonth.find((d) => isSunday(parseISO(d)));
        if (prevInMonth.length === 7 && prevSun && !isStoreClosedHoliday(prevSun)) {
          const prevHasLeave = prevInMonth.some((d) => {
            const st = list[byDate.get(d)!]?.status;
            return Boolean(st && isAbsenceStatus(st));
          });
          if (!prevHasLeave) {
            const prevStart = prevInMonth[0];
            let prevStreakBefore = initialWorkStreak;
            let prevSunBefore = initialConsecutiveSundays;
            for (const s of list) {
              if (s.date >= prevStart) break;
              const isSun = isSunday(parseISO(s.date));
              if (s.status === 'TRABALHO') {
                prevStreakBefore++;
                if (isSun) prevSunBefore++;
              } else {
                prevStreakBefore = 0;
                if (isSun) prevSunBefore = 0;
              }
            }
            // Encontrar par [outroDia, prevSun] válido na semana anterior (priorizando a folga fixa do colaborador!)
            const orderedOthers = prevInMonth
              .filter((d) => d !== prevSun)
              .sort((a, b) => {
                const aFixed = getDay(parseISO(a)) === fixedDow ? 0 : 1;
                const bFixed = getDay(parseISO(b)) === fixedDow ? 0 : 1;
                return aFixed - bFixed;
              });
            for (const other of orderedOthers) {
              const pSet = new Set([other, prevSun]);
              let st = prevStreakBefore;
              let sn = prevSunBefore;
              let ok = true;
              for (const d of prevInMonth) {
                const isSun = isSunday(parseISO(d));
                if (pSet.has(d)) {
                  st = 0;
                  if (isSun) sn = 0;
                } else {
                  st++;
                  if (st > 5) { ok = false; break; }
                  if (isSun) { sn++; if (sn >= 3) { ok = false; break; } }
                }
              }
              if (ok) {
                for (const d of prevInMonth) {
                  const idx = byDate.get(d)!;
                  if (isStoreClosedHoliday(d)) continue;
                  list[idx] = {
                    ...list[idx],
                    status: pSet.has(d) ? (isSunday(parseISO(d)) ? 'FOLGA_DOMINGO' : 'FOLGA') : 'TRABALHO'
                  };
                }
                wIdx--; // reprocessar semana atual agora com streakBefore = 0 e sunBefore = 0
                break;
              }
            }
            continue;
          }
        }
      }

      if (bestPair) {
        const pairSet = new Set(bestPair);
        for (const d of inMonth) {
          const idx = byDate.get(d)!;
          if (lockedHolidayDates.has(d)) continue;
          const isSun = isSunday(parseISO(d));
          if (pairSet.has(d)) {
            list[idx] = {
              ...list[idx],
              status: isSun ? 'FOLGA_DOMINGO' : 'FOLGA'
            };
          } else {
            list[idx] = {
              ...list[idx],
              status: 'TRABALHO'
            };
          }
        }
      }
    } else if (inMonth.length === 6) {
      // Semana parcial de 6 dias na fronteira do mês: manter 1 ou 2 folgas e streak <= 5
      if (currentOffs.length > 2) {
        const removable = currentOffs.filter((s) => !lockedHolidayDates.has(s.date));
        for (const rem of removable) {
          if (weekEntries.filter((s) => s.status !== 'TRABALHO').length <= 2) break;
          const idx = byDate.get(rem.date)!;
          const prev = list[idx];
          list[idx] = { ...prev, status: 'TRABALHO' };
          if (!isPrefixValid(weekEndDate)) {
            list[idx] = prev;
          }
        }
      }
    }
  }

  return list;
}

/**
 * Motor determinístico para geração de escala mensal exclusiva 5x2 (5 dias trabalho, 2 folgas/semana)
 * com conformidade total à CLT e garantia de abertura diária da loja (exceto Natal 25/12 e Ano Novo 01/01).
 */
export function generateCLTSchedule({
  year,
  month,
  employees,
  existingShifts = [],
  initialStates = {}
}: GenerateMonthScheduleOptions): ShiftEntry[] {
  if (employees.length === 0) return [];

  const daysCount = getDaysInMonth(new Date(year, month - 1, 1));

  const allDates: string[] = [];
  for (let d = 1; d <= daysCount; d++) {
    allDates.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  const allDatesSet = new Set(allDates);

  const existingMap = new Map<string, ShiftEntry>();
  for (const s of existingShifts) {
    existingMap.set(`${s.employeeId}_${s.date}`, s);
  }

  // Blocos de semanas do mês (Segunda a Domingo)
  const weeks: { mondayDate: string; sundayDate: string; dates: string[] }[] = [];
  const firstDateObj = parseISO(allDates[0]);
  const lastDateObj = parseISO(allDates[allDates.length - 1]);

  let currentWeekStart = startOfWeek(firstDateObj, { weekStartsOn: 1 });
  const lastWeekEnd = endOfWeek(lastDateObj, { weekStartsOn: 1 });

  while (currentWeekStart <= lastWeekEnd) {
    const currentWeekEnd = endOfWeek(currentWeekStart, { weekStartsOn: 1 });
    const weekDates = eachDayOfInterval({ start: currentWeekStart, end: currentWeekEnd }).map((d) =>
      format(d, 'yyyy-MM-dd')
    );
    weeks.push({
      mondayDate: format(currentWeekStart, 'yyyy-MM-dd'),
      sundayDate: format(currentWeekEnd, 'yyyy-MM-dd'),
      dates: weekDates
    });
    currentWeekStart = addDays(currentWeekStart, 7);
  }

  const MAX_ALLOWED_STREAK = 5;
  const empShiftsMap = new Map<string, ShiftEntry[]>();
  const empInitialStateMap = new Map<string, { streak: number; sundays: number }>();

  // Contadores de folgas por data (por departamento e na loja inteira) para a empresa escolher
  // a 2ª folga dinâmica nos dias com maior cobertura disponível.
  const storeOffCountByDate = new Map<string, number>();
  const deptOffCountByDate = new Map<string, Map<string, number>>();

  const incOffCount = (deptId: string, dateStr: string) => {
    storeOffCountByDate.set(dateStr, (storeOffCountByDate.get(dateStr) || 0) + 1);
    if (!deptOffCountByDate.has(deptId)) {
      deptOffCountByDate.set(deptId, new Map<string, number>());
    }
    const dMap = deptOffCountByDate.get(deptId)!;
    dMap.set(dateStr, (dMap.get(dateStr) || 0) + 1);
  };

  const getOffCount = (deptId: string, dateStr: string): { deptOff: number; storeOff: number } => {
    const deptOff = deptOffCountByDate.get(deptId)?.get(dateStr) || 0;
    const storeOff = storeOffCountByDate.get(dateStr) || 0;
    return { deptOff, storeOff };
  };

  // Pré-contagem das FOLGAS FIXAS e afastamentos de todos os colaboradores
  for (const emp of employees) {
    const fixedOffDay = emp.preferredWeekdayOff ?? 0;
    const deptKey = emp.departmentId || '__default__';
    for (const dateStr of allDates) {
      if (isStoreClosedHoliday(dateStr)) continue;
      const existing = existingMap.get(`${emp.id}_${dateStr}`);
      if (existing && isAbsenceStatus(existing.status)) {
        incOffCount(deptKey, dateStr);
        continue;
      }
      if (getDay(parseISO(dateStr)) === fixedOffDay) {
        incOffCount(deptKey, dateStr);
      }
    }
  }

  // FASE 1: Geração semana a semana respeitando 1 FOLGA FIXA + 1 FOLGA A ESCOLHER PELA EMPRESA,
  // escalonamento legal de domingos, afastamentos e feriados fechados (Natal e Ano Novo).
  employees.forEach((employee, empIndex) => {
    const state = initialStates[employee.id] || {
      currentWorkStreak: employee.currentWorkStreak || 0,
      consecutiveSundaysWorked: employee.consecutiveSundaysWorked ?? employee.consecutiveSundays ?? 0
    };

    empInitialStateMap.set(employee.id, {
      streak: state.currentWorkStreak,
      sundays: state.consecutiveSundaysWorked
    });

    let workStreak = state.currentWorkStreak;
    let consecutiveSundaysWorked = state.consecutiveSundaysWorked;

    const fixedOffDay = employee.preferredWeekdayOff ?? 0;
    const pinnedCompanyOffDay =
      employee.secondPreferredWeekdayOff !== undefined &&
      employee.secondPreferredWeekdayOff !== null &&
      employee.secondPreferredWeekdayOff !== fixedOffDay
        ? employee.secondPreferredWeekdayOff
        : null;
    const hasFixedSundayOff = fixedOffDay === 0 || pinnedCompanyOffDay === 0;
    const rotationGroup = empIndex % 3;
    const deptKey = employee.departmentId || '__default__';

    const empShifts: ShiftEntry[] = [];
    let sundayIdx = 0;

    weeks.forEach((week, weekIdx) => {
      const weekDatesInMonth = week.dates.filter((d) => allDatesSet.has(d));
      if (weekDatesInMonth.length === 0) return;

      const sundayDateInMonth = weekDatesInMonth.find((d) => isSunday(parseISO(d)));
      const isStaggeredSundayOffWeek =
        !hasFixedSundayOff &&
        employees.length >= 2 &&
        Boolean(sundayDateInMonth) &&
        sundayIdx % 3 === rotationGroup;

      if (sundayDateInMonth) {
        sundayIdx++;
      }

      const mustRestSunday =
        Boolean(sundayDateInMonth) &&
        (fixedOffDay === 0 || consecutiveSundaysWorked >= 2 || isStaggeredSundayOffWeek);

      // Datas já bloqueadas como descanso nesta semana (férias/atestado, feriado fechado e FOLGA FIXA)
      const baseOffDates = new Set<string>();
      const holidayDatesInWeek = new Set<string>();
      let fixedOffDateInWeek: string | null = null;

      for (const dStr of weekDatesInMonth) {
        const existing = existingMap.get(`${employee.id}_${dStr}`);
        if (existing && isAbsenceStatus(existing.status)) {
          baseOffDates.add(dStr);
          continue;
        }
        if (isStoreClosedHoliday(dStr)) {
          baseOffDates.add(dStr);
          holidayDatesInWeek.add(dStr);
          continue;
        }
        if (getDay(parseISO(dStr)) === fixedOffDay) {
          baseOffDates.add(dStr);
          fixedOffDateInWeek = dStr;
        }
      }

      const chosenOffDates = new Set<string>(baseOffDates);

      // Na semana com feriado fechado (ex.: Natal 25/12), ele já conta como 1 das 2 folgas da semana 5x2.
      // Se o colaborador OBRIGATORIAMENTE precisa de Domingo FD (2 domingos seguidos trabalhados) e já tem
      // feriado + folga fixa (2 folgas), substitui a folga fixa pelo Domingo FD para manter EXATAMENTE 2 folgas.
      if (
        weekDatesInMonth.length === 7 &&
        consecutiveSundaysWorked >= 2 &&
        sundayDateInMonth &&
        !chosenOffDates.has(sundayDateInMonth)
      ) {
        if (chosenOffDates.size >= 2 && fixedOffDateInWeek && !holidayDatesInWeek.has(fixedOffDateInWeek)) {
          chosenOffDates.delete(fixedOffDateInWeek);
        }
        chosenOffDates.add(sundayDateInMonth);
      }

      // Determinar a 2ª folga semanal (ESCOLHIDA PELA EMPRESA) APENAS se a semana ainda tiver menos de 2 folgas!
      let companyChosenDate: string | null = null;
      const targetWeeklyOffs = weekDatesInMonth.length === 7 ? 2 : weekDatesInMonth.length === 6 ? 2 : 1;

      if (chosenOffDates.size < targetWeeklyOffs) {
        if (fixedOffDay !== 0 && mustRestSunday && sundayDateInMonth && !chosenOffDates.has(sundayDateInMonth)) {
          // Semana de descanso dominical legal/escalonado: a 2ª folga escolhida pela empresa é o Domingo (FD)
          companyChosenDate = sundayDateInMonth;
        } else if (pinnedCompanyOffDay !== null) {
          // Empresa definiu manualmente um dia preferencial específico para a 2ª folga deste colaborador
          const pinnedDate = weekDatesInMonth.find(
            (d) => getDay(parseISO(d)) === pinnedCompanyOffDay && !chosenOffDates.has(d)
          );
          if (pinnedDate) {
            companyChosenDate = pinnedDate;
          }
        } else {
          // 2ª folga DINÂMICA: escolhida pela empresa conforme cobertura diária e limites CLT 5x2
          const requiredOffDays =
            weekDatesInMonth.length === 7 ? 2 : weekDatesInMonth.length === 6 ? 1 : 0;

          // Verificar também se sem uma 2ª folga a sequência ultrapassaria 5 dias nesta semana
          let simStreakWithoutExtra = workStreak;
          let exceedsStreakWithoutExtra = false;
          for (const dStr of weekDatesInMonth) {
            if (chosenOffDates.has(dStr)) {
              simStreakWithoutExtra = 0;
            } else {
              simStreakWithoutExtra++;
              if (simStreakWithoutExtra > MAX_ALLOWED_STREAK) {
                exceedsStreakWithoutExtra = true;
                break;
              }
            }
          }

          // Estimar quantos dias úteis até a folga fixa da próxima semana (para evitar streak > 5 na virada)
          const nextWeek = weekIdx + 1 < weeks.length ? weeks[weekIdx + 1] : null;
          let daysUntilNextFixedOff = 4;
          if (nextWeek) {
            const nextDates = nextWeek.dates.filter((d) => allDatesSet.has(d));
            const idxFixed = nextDates.findIndex(
              (d) => isStoreClosedHoliday(d) || getDay(parseISO(d)) === fixedOffDay
            );
            daysUntilNextFixedOff = idxFixed >= 0 ? idxFixed : Math.min(nextDates.length, 4);
          }

          const needsCompanyOff =
            chosenOffDates.size < requiredOffDays ||
            exceedsStreakWithoutExtra ||
            (weekDatesInMonth.length === 7 && chosenOffDates.size < 2) ||
            (weekDatesInMonth.length === 6 &&
              chosenOffDates.size < 2 &&
              simStreakWithoutExtra + daysUntilNextFixedOff > MAX_ALLOWED_STREAK);

          if (needsCompanyOff) {

            const candidateDates = weekDatesInMonth.filter((d) => !chosenOffDates.has(d));

            let bestDate: string | null = null;
            let bestScore = Number.POSITIVE_INFINITY;

            for (const cand of candidateDates) {
              const trialOff = new Set<string>(chosenOffDates);
              trialOff.add(cand);

              let simStreak = workStreak;
              let simSundays = consecutiveSundaysWorked;
              let maxStreak = workStreak;
              let invalid = false;

              for (const dStr of weekDatesInMonth) {
                const isSun = isSunday(parseISO(dStr));
                if (trialOff.has(dStr)) {
                  simStreak = 0;
                  if (isSun) simSundays = 0;
                } else {
                  simStreak++;
                  if (simStreak > maxStreak) maxStreak = simStreak;
                  if (simStreak > MAX_ALLOWED_STREAK) {
                    invalid = true;
                    break;
                  }
                  if (isSun) {
                    simSundays++;
                    if (simSundays >= 3) {
                      invalid = true;
                      break;
                    }
                  }
                }
              }

              if (invalid) continue;

              const { deptOff, storeOff } = getOffCount(deptKey, cand);
              const candDow = getDay(parseISO(cand));
              // Penalidade alta se terminar a semana com streak que impeça respeitar a folga fixa da próxima semana
              const boundaryRiskPenalty = simStreak + daysUntilNextFixedOff > MAX_ALLOWED_STREAK ? 1000 : 0;
              // Evitar concentrar 2ª folga no domingo se o colaborador não precisa de FD nesta semana
              const nonNeededSundayPenalty = candDow === 0 && !mustRestSunday ? 6 : 0;
              // Preferir manter a sequência final da semana <= 3 para facilitar a próxima semana
              const endStreakPenalty = simStreak >= 4 ? (simStreak - 2) * 4 : 0;
              // Desempate determinístico variando entre colaboradores e semanas
              const rotationTieBreak = ((candDow - ((empIndex + weekIdx * 2) % 7) + 7) % 7) * 0.05;

              const score =
                deptOff * 100 +
                storeOff * 20 +
                boundaryRiskPenalty +
                nonNeededSundayPenalty +
                endStreakPenalty +
                rotationTieBreak;

              if (score < bestScore) {
                bestScore = score;
                bestDate = cand;
              }
            }

            if (bestDate) {
              companyChosenDate = bestDate;
            }
          }
        }
      }

      if (companyChosenDate) {
        chosenOffDates.add(companyChosenDate);
        if (companyChosenDate !== fixedOffDateInWeek) {
          incOffCount(deptKey, companyChosenDate);
        }
      }

      // Emitir os turnos reais desta semana
      for (const dateStr of weekDatesInMonth) {
        const dateObj = parseISO(dateStr);
        const isSun = isSunday(dateObj);
        const closedHoliday = getStoreClosedHoliday(dateStr);

        const existing = existingMap.get(`${employee.id}_${dateStr}`);
        if (existing && isAbsenceStatus(existing.status)) {
          empShifts.push({
            ...existing,
            employeeId: employee.id,
            date: dateStr
          });
          workStreak = 0;
          if (isSun) consecutiveSundaysWorked = 0;
          continue;
        }

        if (closedHoliday) {
          const holidayStatus: ShiftStatus = isSun ? 'FOLGA_DOMINGO' : 'FOLGA';
          empShifts.push({
            id: existing?.id,
            employeeId: employee.id,
            date: dateStr,
            status: holidayStatus,
            notes: `Feriado: ${closedHoliday.name} (Loja Fechada)`
          });
          workStreak = 0;
          if (isSun) consecutiveSundaysWorked = 0;
          continue;
        }

        let chosenStatus: ShiftStatus = 'TRABALHO';
        const isPlannedOff = chosenOffDates.has(dateStr);

        if (isSun) {
          if (
            isPlannedOff ||
            consecutiveSundaysWorked >= 2 ||
            workStreak >= MAX_ALLOWED_STREAK
          ) {
            chosenStatus = 'FOLGA_DOMINGO';
            consecutiveSundaysWorked = 0;
            workStreak = 0;
          } else {
            chosenStatus = 'TRABALHO';
            consecutiveSundaysWorked++;
            workStreak++;
          }
        } else {
          if (workStreak >= MAX_ALLOWED_STREAK || isPlannedOff) {
            chosenStatus = 'FOLGA';
            workStreak = 0;
          } else {
            chosenStatus = 'TRABALHO';
            workStreak++;
          }
        }

        empShifts.push({
          id: existing?.id,
          employeeId: employee.id,
          date: dateStr,
          status: chosenStatus,
          notes: existing?.notes && !existing.notes.includes('Loja Fechada') ? existing.notes : null
        });
      }
    });

    const normalizedEmpShifts = enforceExactTwoOffDaysPerWeek(
      employee,
      empShifts,
      weeks.map((w) => ({ dates: w.dates, inMonthDates: w.dates.filter((d) => allDatesSet.has(d)) })),
      state.currentWorkStreak,
      state.consecutiveSundaysWorked
    );
    empShiftsMap.set(employee.id, normalizedEmpShifts);
  });

  // FASE 2: Garantia de Abertura Diária Obrigatória (todos os dias abertos com >= 1 colaborador trabalhando)
  // Exceto Natal (25/12) e Ano Novo (01/01), que permanecem fechados.
  // Aplica primeiro por departamento (>= 2 colaboradores) e depois na loja inteira (>= 2 colaboradores).
  const ensureGroupDailyCoverage = (groupEmployees: EmployeeInfo[]) => {
    if (groupEmployees.length < 2) return;

    const getWorkingCount = (dateStr: string): number => {
      let count = 0;
      for (const emp of groupEmployees) {
        const sh = empShiftsMap.get(emp.id)?.find((s) => s.date === dateStr);
        if (sh && sh.status === 'TRABALHO') count++;
      }
      return count;
    };

    const getSundaysWorkedCount = (empId: string): number => {
      const list = empShiftsMap.get(empId) || [];
      return list.filter((s) => isSunday(parseISO(s.date)) && s.status === 'TRABALHO').length;
    };

    for (const dateStr of allDates) {
      if (isStoreClosedHoliday(dateStr)) continue;
      if (getWorkingCount(dateStr) > 0) continue;

      const week = weeks.find((w) => w.dates.includes(dateStr));
      if (!week) continue;

      const weekOpenDates = week.dates.filter(
        (d) => allDatesSet.has(d) && !isStoreClosedHoliday(d)
      );
      const targetIsSun = isSunday(parseISO(dateStr));

      // Candidatos: colaboradores com FOLGA ou FOLGA_DOMINGO neste dia (nunca alterar FERIAS/ATESTADO)
      // Prioriza mover a 2ª folga (da empresa) ANTES de mexer na folga fixa do colaborador.
      const targetDow = getDay(parseISO(dateStr));
      const candidates = groupEmployees
        .filter((emp) => {
          const sh = empShiftsMap.get(emp.id)?.find((s) => s.date === dateStr);
          return sh && (sh.status === 'FOLGA' || sh.status === 'FOLGA_DOMINGO');
        })
        .sort((a, b) => {
          const aIsFixed = (a.preferredWeekdayOff ?? 0) === targetDow ? 1 : 0;
          const bIsFixed = (b.preferredWeekdayOff ?? 0) === targetDow ? 1 : 0;
          if (aIsFixed !== bIsFixed) return aIsFixed - bIsFixed;
          if (targetIsSun) {
            return getSundaysWorkedCount(a.id) - getSundaysWorkedCount(b.id);
          }
          return 0;
        });

      let resolved = false;

      // Tentativa A: Trocar a folga deste dia com outro dia da mesma semana que tenha cobertura >= 2
      for (const emp of candidates) {
        const currentShifts = empShiftsMap.get(emp.id)!;
        const init = empInitialStateMap.get(emp.id)!;

        const altDates = weekOpenDates
          .filter((alt) => {
            if (alt === dateStr) return false;
            const sh = currentShifts.find((s) => s.date === alt);
            return sh && sh.status === 'TRABALHO' && getWorkingCount(alt) >= 2;
          })
          .sort((a, b) => getWorkingCount(b) - getWorkingCount(a));

        for (const altDate of altDates) {
          const altIsSun = isSunday(parseISO(altDate));
          const trial = currentShifts.map((s) => {
            if (s.date === dateStr) return { ...s, status: 'TRABALHO' as ShiftStatus };
            if (s.date === altDate) {
              return { ...s, status: (altIsSun ? 'FOLGA_DOMINGO' : 'FOLGA') as ShiftStatus };
            }
            return s;
          });

          if (isSingleEmployeeScheduleValid(emp, trial, init.streak, init.sundays)) {
            empShiftsMap.set(emp.id, trial);
            resolved = true;
            break;
          }
        }
        if (resolved) break;
      }

      if (resolved) continue;

      // Tentativa B: Redistribuir o par de folgas da semana para um colaborador mantendo cobertura >= 1 nos demais dias
      for (const emp of candidates) {
        const currentShifts = empShiftsMap.get(emp.id)!;
        const init = empInitialStateMap.get(emp.id)!;

        const editableWeekDates = weekOpenDates.filter((d) => {
          if (d === dateStr) return false;
          const sh = currentShifts.find((s) => s.date === d);
          if (!sh || isAbsenceStatus(sh.status)) return false;
          const cov = getWorkingCount(d);
          return sh.status === 'TRABALHO' ? cov >= 2 : cov >= 1;
        });

        for (let i = 0; i < editableWeekDates.length && !resolved; i++) {
          for (let j = i + 1; j < editableWeekDates.length && !resolved; j++) {
            const offA = editableWeekDates[i];
            const offB = editableWeekDates[j];

            const trial = currentShifts.map((s) => {
              if (!weekOpenDates.includes(s.date)) return s;
              if (isAbsenceStatus(s.status)) return s;
              if (s.date === offA || s.date === offB) {
                return {
                  ...s,
                  status: (isSunday(parseISO(s.date)) ? 'FOLGA_DOMINGO' : 'FOLGA') as ShiftStatus
                };
              }
              return { ...s, status: 'TRABALHO' as ShiftStatus };
            });

            if (isSingleEmployeeScheduleValid(emp, trial, init.streak, init.sundays)) {
              empShiftsMap.set(emp.id, trial);
              resolved = true;
            }
          }
        }
        if (resolved) break;
      }

      if (resolved) continue;

      // Tentativa C: Se trabalhar neste dia gerar sequência > 5 na semana seguinte, ajustar também 1 folga da próxima semana
      const weekIdx = weeks.indexOf(week);
      const nextWeek = weekIdx >= 0 && weekIdx + 1 < weeks.length ? weeks[weekIdx + 1] : null;
      if (nextWeek) {
        const nextWeekOpenDates = nextWeek.dates.filter(
          (d) => allDatesSet.has(d) && !isStoreClosedHoliday(d)
        );
        for (const emp of candidates) {
          const currentShifts = empShiftsMap.get(emp.id)!;
          const init = empInitialStateMap.get(emp.id)!;

          const altCurrentWeekDates = weekOpenDates.filter((alt) => {
            if (alt === dateStr) return false;
            const sh = currentShifts.find((s) => s.date === alt);
            return sh && sh.status === 'TRABALHO' && getWorkingCount(alt) >= 2;
          });

          const nextWeekWorkDates = nextWeekOpenDates.filter((d) => {
            const sh = currentShifts.find((s) => s.date === d);
            return sh && sh.status === 'TRABALHO' && getWorkingCount(d) >= 2;
          });
          const nextWeekOffDates = nextWeekOpenDates.filter((d) => {
            const sh = currentShifts.find((s) => s.date === d);
            return sh && (sh.status === 'FOLGA' || sh.status === 'FOLGA_DOMINGO');
          });

          for (const altCurr of altCurrentWeekDates) {
            if (resolved) break;
            for (const nwWork of nextWeekWorkDates) {
              if (resolved) break;
              for (const nwOff of nextWeekOffDates) {
                const trial = currentShifts.map((s) => {
                  if (s.date === dateStr) return { ...s, status: 'TRABALHO' as ShiftStatus };
                  if (s.date === altCurr) {
                    return { ...s, status: (isSunday(parseISO(altCurr)) ? 'FOLGA_DOMINGO' : 'FOLGA') as ShiftStatus };
                  }
                  if (s.date === nwWork) {
                    return { ...s, status: (isSunday(parseISO(nwWork)) ? 'FOLGA_DOMINGO' : 'FOLGA') as ShiftStatus };
                  }
                  if (s.date === nwOff) return { ...s, status: 'TRABALHO' as ShiftStatus };
                  return s;
                });

                if (isSingleEmployeeScheduleValid(emp, trial, init.streak, init.sundays)) {
                  empShiftsMap.set(emp.id, trial);
                  resolved = true;
                  break;
                }
              }
            }
          }
          if (resolved) break;
        }
      }

      if (resolved) continue;

      // Tentativa D: Em semanas parciais de fronteira de mês, promover o dia para TRABALHO se continuar 100% válido
      for (const emp of candidates) {
        const currentShifts = empShiftsMap.get(emp.id)!;
        const init = empInitialStateMap.get(emp.id)!;

        const trial = currentShifts.map((s) =>
          s.date === dateStr ? { ...s, status: 'TRABALHO' as ShiftStatus } : s
        );

        if (isSingleEmployeeScheduleValid(emp, trial, init.streak, init.sundays)) {
          empShiftsMap.set(emp.id, trial);
          resolved = true;
          break;
        }
      }
    }
  };

  // 1) Balancear cobertura diária dentro de cada departamento com >= 2 colaboradores
  const byDept = new Map<string, EmployeeInfo[]>();
  for (const emp of employees) {
    const key = emp.departmentId || '__default__';
    if (!byDept.has(key)) byDept.set(key, []);
    byDept.get(key)!.push(emp);
  }
  for (const deptEmployees of byDept.values()) {
    ensureGroupDailyCoverage(deptEmployees);
  }

  // 2) Garantir cobertura diária no nível geral da loja
  ensureGroupDailyCoverage(employees);

  // Montar lista final preservando a ordem dos colaboradores
  const generatedShifts: ShiftEntry[] = [];
  for (const emp of employees) {
    const list = empShiftsMap.get(emp.id);
    if (list) {
      generatedShifts.push(...list);
    }
  }

  return generatedShifts;
}

export interface CopyWeekScheduleOptions {
  year: number;
  month: number;
  employees: EmployeeInfo[];
  existingShifts: ShiftEntry[];
  sourceWeekIndex: number; // 0-based index among Monday-Sunday weeks of the month
  targetWeekIndices?: number[]; // Se omitido/vazio, copia para TODAS as demais semanas do mês
  copyScope?: 'full' | 'weekdays'; // 'full' = Seg a Dom, 'weekdays' = Seg a Sex
}

/**
 * Copia o padrão de uma semana (Seg–Dom ou Seg–Sex) para outras semanas do mesmo mês,
 * respeitando Natal (25/12), Ano Novo (01/01), Férias/Atestados e ajustando automaticamente
 * qualquer conflito CLT 5x2 (máx. 5 dias seguidos, máx. 2 domingos seguidos e 2 folgas/semana)
 * para nunca exibir erros de escala na tela.
 */
export function copyWeekSchedule({
  year,
  month,
  employees,
  existingShifts,
  sourceWeekIndex,
  targetWeekIndices,
  copyScope = 'full'
}: CopyWeekScheduleOptions): ShiftEntry[] {
  if (employees.length === 0) return [];

  const daysCount = getDaysInMonth(new Date(year, month - 1, 1));
  const allDates: string[] = [];
  for (let d = 1; d <= daysCount; d++) {
    allDates.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  const allDatesSet = new Set(allDates);

  // Semanas (Segunda a Domingo) do mês
  const weeks: { index: number; dates: string[]; inMonthDates: string[] }[] = [];
  const firstDateObj = parseISO(allDates[0]);
  const lastDateObj = parseISO(allDates[allDates.length - 1]);
  let cursor = startOfWeek(firstDateObj, { weekStartsOn: 1 });
  const lastEnd = endOfWeek(lastDateObj, { weekStartsOn: 1 });
  let idx = 0;
  while (cursor <= lastEnd) {
    const wEnd = endOfWeek(cursor, { weekStartsOn: 1 });
    const dates = eachDayOfInterval({ start: cursor, end: wEnd }).map((d) => format(d, 'yyyy-MM-dd'));
    weeks.push({
      index: idx++,
      dates,
      inMonthDates: dates.filter((d) => allDatesSet.has(d))
    });
    cursor = addDays(cursor, 7);
  }

  const clampedSourceIdx = Math.max(0, Math.min(sourceWeekIndex, weeks.length - 1));
  const sourceWeek = weeks[clampedSourceIdx];
  const targets =
    targetWeekIndices && targetWeekIndices.length > 0
      ? new Set(targetWeekIndices.filter((i) => i >= 0 && i < weeks.length && i !== clampedSourceIdx))
      : new Set(weeks.map((w) => w.index).filter((i) => i !== clampedSourceIdx));

  // Mapa de turnos atuais (fallback para gerar base se vazio)
  const baseShifts =
    existingShifts.length > 0
      ? existingShifts
      : generateCLTSchedule({ year, month, employees });

  const shiftMap = new Map<string, ShiftEntry>();
  for (const s of baseShifts) {
    shiftMap.set(`${s.employeeId}_${s.date}`, { ...s });
  }

  // Para cada colaborador, montar o molde da semana de origem (por dia da semana 0..6)
  const resultMap = new Map<string, ShiftEntry[]>();

  for (const emp of employees) {
    const templateByDow = new Map<number, ShiftStatus>();
    for (const dStr of sourceWeek.inMonthDates) {
      const dow = getDay(parseISO(dStr));
      const existing = shiftMap.get(`${emp.id}_${dStr}`);
      const st = existing?.status || 'TRABALHO';
      // Nunca propagar férias/atestado/afastamento nem folga de Natal como se fosse folga normal de sexta-feira
      if (isStoreClosedHoliday(dStr) || isAbsenceStatus(st)) {
        templateByDow.set(dow, 'TRABALHO');
      } else {
        templateByDow.set(dow, st);
      }
    }

    const empList: ShiftEntry[] = [];

    for (const week of weeks) {
      const isTarget = targets.has(week.index);
      for (const dStr of week.inMonthDates) {
        const dow = getDay(parseISO(dStr));
        const isSun = dow === 0;
        const closedHoliday = getStoreClosedHoliday(dStr);
        const current = shiftMap.get(`${emp.id}_${dStr}`);

        if (current && isAbsenceStatus(current.status)) {
          empList.push({ ...current, employeeId: emp.id, date: dStr });
          continue;
        }

        if (closedHoliday) {
          empList.push({
            id: current?.id,
            employeeId: emp.id,
            date: dStr,
            status: isSun ? 'FOLGA_DOMINGO' : 'FOLGA',
            notes: `Feriado: ${closedHoliday.name} (Loja Fechada)`
          });
          continue;
        }

        const cleanNotes =
          current?.notes &&
          !current.notes.startsWith('Turno:') &&
          !current.notes.includes('Loja Fechada')
            ? current.notes
            : null;

        const shouldCopyDay =
          isTarget &&
          (copyScope === 'full' || (dow >= 1 && dow <= 5)) &&
          templateByDow.has(dow);

        if (shouldCopyDay) {
          let copiedStatus = templateByDow.get(dow)!;
          if (isSun && copiedStatus === 'FOLGA') copiedStatus = 'FOLGA_DOMINGO';
          if (!isSun && copiedStatus === 'FOLGA_DOMINGO') copiedStatus = 'FOLGA';
          empList.push({
            id: current?.id,
            employeeId: emp.id,
            date: dStr,
            status: copiedStatus,
            notes: cleanNotes
          });
        } else {
          empList.push({
            id: current?.id,
            employeeId: emp.id,
            date: dStr,
            status: current?.status || 'TRABALHO',
            notes: cleanNotes,
            entryTime: current?.entryTime ?? null,
            breakTime: current?.breakTime ?? null,
            exitTime: current?.exitTime ?? null,
            workSector: current?.workSector ?? null
          });
        }
      }
    }

    // Normalização CLT 5x2 exata: garante EXATAMENTE 2 folgas por semana completa (já contando domingo e feriado),
    // máximo 5 dias contínuos e máximo 2 domingos seguidos sem nunca gerar 3 folgas na semana.
    const normalizedList = enforceExactTwoOffDaysPerWeek(emp, empList, weeks, 0, 0);
    resultMap.set(emp.id, normalizedList);
  }

  // Garantir cobertura diária na loja se >= 2 colaboradores
  if (employees.length >= 2) {
    for (const dateStr of allDates) {
      if (isStoreClosedHoliday(dateStr)) continue;
      let working = 0;
      for (const emp of employees) {
        const sh = resultMap.get(emp.id)?.find((s) => s.date === dateStr);
        if (sh?.status === 'TRABALHO') working++;
      }
      if (working > 0) continue;

      const targetDow = getDay(parseISO(dateStr));
      const week = weeks.find((w) => w.inMonthDates.includes(dateStr));
      if (!week) continue;

      const candidates = employees
        .filter((emp) => {
          const sh = resultMap.get(emp.id)?.find((s) => s.date === dateStr);
          return sh && (sh.status === 'FOLGA' || sh.status === 'FOLGA_DOMINGO');
        })
        .sort((a, b) => {
          const aFixed = (a.preferredWeekdayOff ?? 0) === targetDow ? 1 : 0;
          const bFixed = (b.preferredWeekdayOff ?? 0) === targetDow ? 1 : 0;
          return aFixed - bFixed;
        });

      let resolved = false;
      for (const emp of candidates) {
        const list = resultMap.get(emp.id)!;
        const altDates = week.inMonthDates.filter((d) => {
          if (d === dateStr || isStoreClosedHoliday(d)) return false;
          const sh = list.find((s) => s.date === d);
          if (!sh || sh.status !== 'TRABALHO') return false;
          let cov = 0;
          for (const other of employees) {
            if (resultMap.get(other.id)?.find((s) => s.date === d)?.status === 'TRABALHO') cov++;
          }
          return cov >= 2;
        });

        for (const alt of altDates) {
          const altIsSun = isSunday(parseISO(alt));
          const trial = list.map((s) => {
            if (s.date === dateStr) return { ...s, status: 'TRABALHO' as ShiftStatus };
            if (s.date === alt) return { ...s, status: (altIsSun ? 'FOLGA_DOMINGO' : 'FOLGA') as ShiftStatus };
            return s;
          });
          if (validateCLTCompliance([emp], trial, { checkStoreCoverage: false }).isCompliant) {
            resultMap.set(emp.id, trial);
            resolved = true;
            break;
          }
        }
        if (resolved) break;
      }
    }
  }

  const finalShifts: ShiftEntry[] = [];
  for (const emp of employees) {
    finalShifts.push(...(resultMap.get(emp.id) || []));
  }
  return finalShifts;
}
