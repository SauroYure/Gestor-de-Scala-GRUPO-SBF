'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  DepartmentInfo,
  EmployeeInfo,
  SHIFT_LABELS,
  STORE_WORK_SECTORS,
  ShiftEntry,
  ShiftStatus,
  classifyShiftPeriod,
  classifyShiftPeriodForDay
} from '@/lib/types';
import { getStoreClosedHoliday } from '@/lib/holidays';
import { authFetch } from '@/lib/apiClient';
import {
  mergeEmployeesWithLocalOverrides,
  mergeShiftsWithLocalOverrides
} from '@/lib/localShiftStore';
import { getPdfWatermarkDataUrl } from '@/lib/pdfWatermark';
import {
  X,
  Printer,
  FileDown,
  Calendar,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Layers,
  MapPin,
  Sun,
  Moon,
  Users,
  RefreshCw,
  Clock,
  CheckSquare,
  Square,
  LayoutGrid,
  FileText
} from 'lucide-react';
import {
  addDays,
  eachDayOfInterval,
  endOfWeek,
  format,
  getDaysInMonth,
  parseISO,
  startOfWeek
} from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface DailySchedulePdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  year: number;
  month: number;
  storeId: string;
  storeName?: string;
  storeCode?: string;
  departments: DepartmentInfo[];
  initialDepartmentId?: string;
  initialEmployees: EmployeeInfo[];
  initialShifts: ShiftEntry[];
}

type PdfScopeMode = 'day' | 'week';
type WeeklyLayoutMode = 'grid' | 'daily_pages';
type GroupMode = 'period' | 'sector' | 'order';

interface DailyRow {
  emp: EmployeeInfo;
  deptName: string;
  status: ShiftStatus;
  entryTime: string;
  breakTime: string;
  exitTime: string;
  workSector: string;
  hasCustomHours: boolean;
  hasCustomSector: boolean;
  notes: string;
  period: 'abertura' | 'fechamento';
}

interface WeekRangeOption {
  index: number;
  label: string;
  shortRange: string;
  dates: string[]; // YYYY-MM-DD dentro do mês (Seg a Dom)
}

function escapeHtml(val: string | null | undefined): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STATUS_PRINT_STYLE: Record<
  ShiftStatus,
  { code: string; label: string; bg: string; color: string; border: string }
> = {
  TRABALHO: {
    code: 'T',
    label: 'Trabalho',
    bg: '#f1f5f9',
    color: '#0f172a',
    border: '#64748b'
  },
  FOLGA: {
    code: 'F',
    label: 'Folga Semanal',
    bg: '#dcfce7',
    color: '#14532d',
    border: '#16a34a'
  },
  FOLGA_DOMINGO: {
    code: 'FD',
    label: 'Folga de Domingo',
    bg: '#fef3c7',
    color: '#78350f',
    border: '#d97706'
  },
  FERIAS: {
    code: 'FE',
    label: 'Férias',
    bg: '#dbeafe',
    color: '#1e3a8a',
    border: '#2563eb'
  },
  ATESTADO: {
    code: 'A',
    label: 'Atestado Médico',
    bg: '#fee2e2',
    color: '#7f1d1d',
    border: '#dc2626'
  },
  AFASTAMENTO: {
    code: 'AF',
    label: 'Afastamento',
    bg: '#f3e8ff',
    color: '#581c87',
    border: '#9333ea'
  }
};

function shortenSector(sector: string): string {
  return sector
    .replace(/^Setor\s+/i, '')
    .replace(/\s*\(Roda Todos os Setores\)/i, '')
    .replace(/Retirada de Pedidos/i, 'Retirada')
    .trim();
}

export default function DailySchedulePdfModal({
  isOpen,
  onClose,
  year,
  month,
  storeId,
  storeName,
  storeCode,
  departments,
  initialDepartmentId = '',
  initialEmployees,
  initialShifts
}: DailySchedulePdfModalProps) {
  const [scopeMode, setScopeMode] = useState<PdfScopeMode>('week');
  const [weeklyLayout, setWeeklyLayout] = useState<WeeklyLayoutMode>('grid');
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [selectedWeekIndex, setSelectedWeekIndex] = useState<number>(0);
  const [selectedWeekDates, setSelectedWeekDates] = useState<string[]>([]);

  const [selectedDeptId, setSelectedDeptId] = useState<string>(initialDepartmentId);
  const [selectedWorkSector, setSelectedWorkSector] = useState<string>('');
  const [groupMode, setGroupMode] = useState<GroupMode>('period');
  const [includeOffList, setIncludeOffList] = useState<boolean>(true);
  const [includeSignCol, setIncludeSignCol] = useState<boolean>(false);

  const [storeEmployees, setStoreEmployees] = useState<EmployeeInfo[]>(initialEmployees);
  const [storeShifts, setStoreShifts] = useState<ShiftEntry[]>(initialShifts);
  const [isLoadingStoreData, setIsLoadingStoreData] = useState<boolean>(false);

  const daysInMonth = useMemo(() => getDaysInMonth(new Date(year, month - 1, 1)), [year, month]);

  // Calcular todas as semanas (Segunda a Domingo) do mês selecionado
  const monthWeeks = useMemo<WeekRangeOption[]>(() => {
    const allDates: string[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      allDates.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    const inMonthSet = new Set(allDates);
    const list: WeekRangeOption[] = [];
    let cursor = startOfWeek(parseISO(allDates[0]), { weekStartsOn: 1 });
    const lastEnd = endOfWeek(parseISO(allDates[allDates.length - 1]), { weekStartsOn: 1 });
    const mm = String(month).padStart(2, '0');
    let idx = 0;
    while (cursor <= lastEnd) {
      const wEnd = endOfWeek(cursor, { weekStartsOn: 1 });
      const dates = eachDayOfInterval({ start: cursor, end: wEnd })
        .map((dt) => format(dt, 'yyyy-MM-dd'))
        .filter((ds) => inMonthSet.has(ds));
      if (dates.length > 0) {
        const firstD = dates[0].slice(8, 10);
        const lastD = dates[dates.length - 1].slice(8, 10);
        const firstW = format(parseISO(dates[0]), 'EEE', { locale: ptBR }).replace('.', '');
        const lastW = format(parseISO(dates[dates.length - 1]), 'EEE', { locale: ptBR }).replace('.', '');
        list.push({
          index: idx,
          label: `Semana ${idx + 1} — ${firstD}/${mm} (${firstW}) a ${lastD}/${mm} (${lastW})`,
          shortRange: `${firstD}/${mm} a ${lastD}/${mm}/${year}`,
          dates
        });
        idx++;
      }
      cursor = addDays(cursor, 7);
    }
    return list;
  }, [year, month, daysInMonth]);

  // Sincronizar filtros iniciais ao abrir o modal
  useEffect(() => {
    if (!isOpen) return;
    const today = new Date();
    let initialDay = 1;
    if (today.getFullYear() === year && today.getMonth() + 1 === month) {
      initialDay = today.getDate();
    }
    setSelectedDay(initialDay);

    const initialDateIso = `${year}-${String(month).padStart(2, '0')}-${String(initialDay).padStart(2, '0')}`;
    const matchingWeek =
      monthWeeks.find((w) => w.dates.includes(initialDateIso)) ||
      monthWeeks.find((w) => w.dates.length === 7) ||
      monthWeeks[0];

    if (matchingWeek) {
      setSelectedWeekIndex(matchingWeek.index);
      setSelectedWeekDates(matchingWeek.dates);
    }

    setSelectedDeptId(initialDepartmentId || '');
    setSelectedWorkSector('');
    setStoreEmployees(initialEmployees);
    setStoreShifts(initialShifts);
  }, [isOpen, year, month, initialDepartmentId, initialEmployees, initialShifts, monthWeeks]);

  // Ao trocar a semana selecionada, selecionar todos os dias dela por padrão (Seg a Dom)
  const handleSelectWeek = (idx: number) => {
    setSelectedWeekIndex(idx);
    const w = monthWeeks.find((item) => item.index === idx);
    if (w) {
      setSelectedWeekDates(w.dates);
    }
  };

  const toggleWeekDate = (dateStr: string) => {
    setSelectedWeekDates((prev) => {
      if (prev.includes(dateStr)) {
        // Mantém ao menos 1 dia selecionado
        if (prev.length <= 1) return prev;
        return prev.filter((d) => d !== dateStr);
      }
      return [...prev, dateStr].sort();
    });
  };

  // Buscar todos os turnos da loja para o mês (garante dados completos mesmo ao trocar de time no modal)
  useEffect(() => {
    if (!isOpen || !storeId) return;
    let active = true;
    (async () => {
      setIsLoadingStoreData(true);
      try {
        const qs = new URLSearchParams({
          year: String(year),
          month: String(month),
          storeId
        });
        const res = await authFetch(`/api/schedule?${qs.toString()}`);
        if (res.ok && active) {
          const data = await res.json();
          const serverEmps: EmployeeInfo[] = data.allStoreEmployees || data.employees || [];
          const resolvedEmps = data.cloudPersistent
            ? serverEmps
            : mergeEmployeesWithLocalOverrides(storeId, serverEmps);
          const serverShifts: ShiftEntry[] = data.shifts || [];
          const allowedIds = new Set(resolvedEmps.map((e) => e.id));
          const resolvedShifts = data.cloudPersistent
            ? serverShifts
            : mergeShiftsWithLocalOverrides(storeId, year, month, serverShifts, allowedIds);
          setStoreEmployees(resolvedEmps);
          setStoreShifts(resolvedShifts);
        }
      } catch (err) {
        console.error('Erro ao carregar dados completos para PDF:', err);
      } finally {
        if (active) setIsLoadingStoreData(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isOpen, storeId, year, month]);

  const clampedDay = Math.max(1, Math.min(selectedDay, daysInMonth));
  const selectedDateStr = `${year}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  const activeWeek = useMemo(
    () => monthWeeks.find((w) => w.index === selectedWeekIndex) || monthWeeks[0] || null,
    [monthWeeks, selectedWeekIndex]
  );

  const effectiveWeekDates = useMemo(() => {
    if (!activeWeek) return [];
    const allowed = new Set(activeWeek.dates);
    const filtered = selectedWeekDates.filter((d) => allowed.has(d)).sort();
    return filtered.length > 0 ? filtered : activeWeek.dates;
  }, [activeWeek, selectedWeekDates]);

  const deptNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of departments) {
      map.set(d.id, d.name);
    }
    return map;
  }, [departments]);

  const activeDepartment = useMemo(
    () => (selectedDeptId ? departments.find((d) => d.id === selectedDeptId) || null : null),
    [departments, selectedDeptId]
  );

  // Mapa rápido employeeId_date -> ShiftEntry
  const shiftLookup = useMemo(() => {
    const map = new Map<string, ShiftEntry>();
    for (const s of storeShifts) {
      map.set(`${s.employeeId}_${s.date}`, s);
    }
    return map;
  }, [storeShifts]);

  // Colaboradores filtrados por Time/Setor
  const deptEmployees = useMemo(
    () =>
      selectedDeptId
        ? storeEmployees.filter((e) => e.departmentId === selectedDeptId)
        : storeEmployees,
    [storeEmployees, selectedDeptId]
  );

  // Postos disponíveis na loja para os colaboradores do filtro atual
  const availableSectors = useMemo(() => {
    const sectorSet = new Set<string>();
    const relevantDates = new Set(scopeMode === 'day' ? [selectedDateStr] : effectiveWeekDates);
    for (const emp of deptEmployees) {
      if (emp.workSector) sectorSet.add(emp.workSector);
      for (const ds of relevantDates) {
        const sh = shiftLookup.get(`${emp.id}_${ds}`);
        if (sh?.workSector) sectorSet.add(sh.workSector);
      }
    }
    const ordered: string[] = [];
    for (const s of STORE_WORK_SECTORS) {
      if (sectorSet.has(s)) ordered.push(s);
    }
    for (const s of Array.from(sectorSet).sort()) {
      if (!ordered.includes(s)) ordered.push(s);
    }
    return ordered;
  }, [deptEmployees, scopeMode, selectedDateStr, effectiveWeekDates, shiftLookup]);

  // Helper para montar linhas de UM dia específico
  const buildDayData = (dateStr: string) => {
    const holiday = getStoreClosedHoliday(dateStr);
    const allRows: DailyRow[] = deptEmployees.map((emp) => {
      const sh = shiftLookup.get(`${emp.id}_${dateStr}`);
      const status: ShiftStatus = sh?.status || (holiday ? 'FOLGA' : 'TRABALHO');
      const hasCustomHours =
        status === 'TRABALHO' && Boolean(sh?.entryTime || sh?.breakTime || sh?.exitTime);
      const hasCustomSector = status === 'TRABALHO' && Boolean(sh?.workSector);
      const entryTime =
        hasCustomHours && sh?.entryTime ? sh.entryTime : emp.entryTime || '08:00';
      const breakTime =
        hasCustomHours && sh?.breakTime ? sh.breakTime : emp.breakTime || '12:00 - 13:00';
      const exitTime =
        hasCustomHours && sh?.exitTime ? sh.exitTime : emp.exitTime || '17:48';
      const workSector =
        hasCustomSector && sh?.workSector ? sh.workSector : emp.workSector || '';
      const period = classifyShiftPeriodForDay(emp, sh);
      return {
        emp,
        deptName: deptNameById.get(emp.departmentId) || emp.departmentName || 'Geral',
        status,
        entryTime,
        breakTime,
        exitTime,
        workSector,
        hasCustomHours,
        hasCustomSector,
        notes: sh?.notes || '',
        period
      };
    });

    const filteredRows = allRows.filter((row) => {
      if (!selectedWorkSector) return true;
      if (selectedWorkSector === '__UNASSIGNED__') return !row.workSector;
      return row.workSector === selectedWorkSector;
    });

    const workingRows = filteredRows.filter((r) => r.status === 'TRABALHO');
    const offRows = filteredRows.filter((r) => r.status !== 'TRABALHO');
    const aberturaCount = workingRows.filter((r) => r.period === 'abertura').length;
    const fechamentoCount = workingRows.filter((r) => r.period === 'fechamento').length;

    const sections: {
      id: string;
      title: string;
      accent: 'amber' | 'blue' | 'slate';
      rows: DailyRow[];
    }[] = [];

    if (groupMode === 'order') {
      if (workingRows.length > 0) {
        sections.push({
          id: 'all',
          title: 'Colaboradores Escalados no Dia',
          accent: 'slate',
          rows: workingRows
        });
      }
    } else if (groupMode === 'period') {
      const ab = workingRows.filter((r) => r.period === 'abertura');
      const fe = workingRows.filter((r) => r.period === 'fechamento');
      if (ab.length > 0) {
        sections.push({
          id: 'abertura',
          title: `Turno Manhã / Abertura (${ab.length})`,
          accent: 'amber',
          rows: ab
        });
      }
      if (fe.length > 0) {
        sections.push({
          id: 'fechamento',
          title: `Turno Fechamento (${fe.length})`,
          accent: 'blue',
          rows: fe
        });
      }
    } else {
      const bySector = new Map<string, DailyRow[]>();
      for (const row of workingRows) {
        const key = row.workSector || 'Sem setor / posto definido';
        if (!bySector.has(key)) bySector.set(key, []);
        bySector.get(key)!.push(row);
      }
      const keys = Array.from(bySector.keys()).sort((a, b) => {
        if (a.startsWith('Sem setor')) return 1;
        if (b.startsWith('Sem setor')) return -1;
        return a.localeCompare(b, 'pt-BR');
      });
      for (const sec of keys) {
        sections.push({
          id: sec,
          title: `${sec} (${bySector.get(sec)!.length})`,
          accent: 'slate',
          rows: bySector.get(sec)!.sort((a, b) => {
            if (a.period !== b.period) return a.period === 'abertura' ? -1 : 1;
            return a.entryTime.localeCompare(b.entryTime);
          })
        });
      }
    }

    return {
      dateStr,
      holiday,
      workingRows,
      offRows,
      aberturaCount,
      fechamentoCount,
      sections
    };
  };

  const singleDayData = useMemo(
    () => buildDayData(selectedDateStr),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedDateStr, deptEmployees, shiftLookup, selectedWorkSector, groupMode, deptNameById]
  );

  // Colaboradores ordenados para a grade semanal (Seg–Dom)
  const weeklyEmployees = useMemo(() => {
    const filtered = deptEmployees.filter((emp) => {
      if (!selectedWorkSector) return true;
      const matchesAnyDay = effectiveWeekDates.some((ds) => {
        const sh = shiftLookup.get(`${emp.id}_${ds}`);
        const effSector = sh?.workSector || emp.workSector || '';
        if (selectedWorkSector === '__UNASSIGNED__') return !effSector;
        return effSector === selectedWorkSector;
      });
      return matchesAnyDay;
    });

    if (groupMode === 'period') {
      const ab = filtered.filter((e) => classifyShiftPeriod(e) === 'abertura');
      const fe = filtered.filter((e) => classifyShiftPeriod(e) === 'fechamento');
      return [...ab, ...fe];
    }
    if (groupMode === 'sector') {
      return [...filtered].sort((a, b) => {
        const sa = a.workSector || 'ZZZ';
        const sb = b.workSector || 'ZZZ';
        if (sa !== sb) return sa.localeCompare(sb, 'pt-BR');
        return a.name.localeCompare(b.name, 'pt-BR');
      });
    }
    return filtered;
  }, [deptEmployees, selectedWorkSector, effectiveWeekDates, shiftLookup, groupMode]);

  // Totais diários para o rodapé da grade semanal
  const weeklyDailyTotals = useMemo(() => {
    return effectiveWeekDates.map((ds) => {
      const holiday = getStoreClosedHoliday(ds);
      let total = 0;
      let abertura = 0;
      let fechamento = 0;
      for (const emp of weeklyEmployees) {
        const sh = shiftLookup.get(`${emp.id}_${ds}`);
        const status: ShiftStatus = sh?.status || (holiday ? 'FOLGA' : 'TRABALHO');
        if (status === 'TRABALHO') {
          total++;
          if (classifyShiftPeriodForDay(emp, sh) === 'abertura') abertura++;
          else fechamento++;
        }
      }
      return { dateStr: ds, holiday, total, abertura, fechamento };
    });
  }, [effectiveWeekDates, weeklyEmployees, shiftLookup]);

  const formattedDateFull = (ds: string) => {
    try {
      const raw = format(parseISO(ds), "EEEE, dd 'de' MMMM 'de' yyyy", { locale: ptBR });
      return raw.charAt(0).toUpperCase() + raw.slice(1);
    } catch {
      return ds;
    }
  };

  const formattedDateShort = (ds: string) => {
    const [y, m, d] = ds.split('-');
    return `${d}/${m}/${y}`;
  };

  if (!isOpen) return null;

  // --- CONSTRUIR HTML DE 1 PÁGINA DIÁRIA (USADO TANTO NO MODO 1 DIA QUANTO EM "FOLHAS DIÁRIAS DA SEMANA") ---
  const renderDailyPageBody = (
    dateStr: string,
    issuedAt: string,
    isLastPage: boolean
  ): string => {
    const dayData = buildDayData(dateStr);
    const storeLabel = `${storeName || 'Loja Grupo SBF'}${storeCode ? ` (${storeCode})` : ''}`;
    const deptLabel = activeDepartment
      ? `${activeDepartment.name}${activeDepartment.leaderName ? ` • Liderança: ${activeDepartment.leaderName}` : ''}`
      : 'Todos os Times da Loja';
    const sectorFilterLabel =
      selectedWorkSector === '__UNASSIGNED__'
        ? 'Sem setor definido'
        : selectedWorkSector || 'Todos os Postos / Setores';
    const showDeptCol = !selectedDeptId;

    const renderSectionRows = (rows: DailyRow[], startIndex: number) =>
      rows
        .map((row, idx) => {
          const periodBadge =
            row.period === 'abertura'
              ? '<span class="pill pill-ab">MANHÃ</span>'
              : '<span class="pill pill-fe">FECH.</span>';
          const customHourFlag = row.hasCustomHours
            ? '<div class="tag-custom">★ Horário do dia</div>'
            : '';
          const customSectorFlag = row.hasCustomSector
            ? '<div class="tag-sector">★ Setor do dia</div>'
            : '';
          return `
            <tr>
              <td class="col-num">${startIndex + idx + 1}</td>
              <td class="col-emp">
                <div class="emp-name">${escapeHtml(row.emp.name)}</div>
                <div class="emp-meta">
                  <span class="mat">${escapeHtml(row.emp.matricula)}</span>
                  ${row.emp.role ? ` • ${escapeHtml(row.emp.role)}` : ''}
                </div>
              </td>
              ${showDeptCol ? `<td class="col-dept">${escapeHtml(row.deptName)}</td>` : ''}
              <td class="col-period">${periodBadge}</td>
              <td class="col-sector">
                ${row.workSector ? `<span class="sector-pill">${escapeHtml(row.workSector)}</span>` : '<span class="muted">—</span>'}
                ${customSectorFlag}
              </td>
              <td class="col-time ${row.hasCustomHours ? 'time-custom' : ''}">
                <strong>${escapeHtml(row.entryTime)}</strong>
                ${customHourFlag}
              </td>
              <td class="col-break">${escapeHtml(row.breakTime)}</td>
              <td class="col-time ${row.hasCustomHours ? 'time-custom' : ''}">
                <strong>${escapeHtml(row.exitTime)}</strong>
              </td>
              ${includeSignCol ? '<td class="col-sign"></td>' : `<td class="col-notes">${row.notes ? escapeHtml(row.notes) : '<span class="muted">—</span>'}</td>`}
            </tr>
          `;
        })
        .join('');

    let runningIdx = 0;
    const sectionsHtml =
      dayData.sections.length === 0
        ? `<div class="empty-box">${
            dayData.holiday
              ? `<strong>${escapeHtml(dayData.holiday.name)} — Loja Fechada</strong><br/>Nenhum colaborador escalado para trabalho neste feriado.`
              : 'Nenhum colaborador escalado para trabalho com os filtros selecionados nesta data.'
          }</div>`
        : dayData.sections
            .map((sec) => {
              const headerClass =
                sec.accent === 'amber'
                  ? 'sec-header sec-amber'
                  : sec.accent === 'blue'
                  ? 'sec-header sec-blue'
                  : 'sec-header sec-slate';
              const bodyRows = renderSectionRows(sec.rows, runningIdx);
              runningIdx += sec.rows.length;
              return `
                <div class="section-block">
                  <div class="${headerClass}">${escapeHtml(sec.title)}</div>
                  <table>
                    <thead>
                      <tr>
                        <th style="width:26px;text-align:center;">#</th>
                        <th>Colaborador</th>
                        ${showDeptCol ? '<th style="width:105px;">Time</th>' : ''}
                        <th style="width:56px;text-align:center;">Turno</th>
                        <th style="width:128px;">Setor / Posto</th>
                        <th style="width:62px;text-align:center;">Entrada</th>
                        <th style="width:88px;text-align:center;">Intervalo</th>
                        <th style="width:62px;text-align:center;">Saída</th>
                        ${includeSignCol ? '<th style="width:110px;text-align:center;">Visto / Assin.</th>' : '<th style="width:110px;">Observações</th>'}
                      </tr>
                    </thead>
                    <tbody>
                      ${bodyRows}
                    </tbody>
                  </table>
                </div>
              `;
            })
            .join('');

    const offHtml =
      includeOffList && dayData.offRows.length > 0
        ? `
          <div class="section-block off-block">
            <div class="sec-header sec-off">Folgas e Ausências no Dia (${dayData.offRows.length})</div>
            <table>
              <thead>
                <tr>
                  <th style="width:26px;text-align:center;">#</th>
                  <th>Colaborador</th>
                  ${showDeptCol ? '<th style="width:110px;">Time</th>' : ''}
                  <th style="width:130px;text-align:center;">Situação</th>
                  <th>Observações</th>
                </tr>
              </thead>
              <tbody>
                ${dayData.offRows
                  .map((r, i) => {
                    const st = STATUS_PRINT_STYLE[r.status] || STATUS_PRINT_STYLE.FOLGA;
                    return `
                      <tr>
                        <td class="col-num">${i + 1}</td>
                        <td class="col-emp">
                          <div class="emp-name">${escapeHtml(r.emp.name)}</div>
                          <div class="emp-meta"><span class="mat">${escapeHtml(r.emp.matricula)}</span>${r.emp.role ? ` • ${escapeHtml(r.emp.role)}` : ''}</div>
                        </td>
                        ${showDeptCol ? `<td class="col-dept">${escapeHtml(r.deptName)}</td>` : ''}
                        <td style="text-align:center;">
                          <span class="status-badge" style="background:${st.bg};color:${st.color};border:1.2px solid ${st.border};">
                            ${st.code} — ${escapeHtml(st.label)}
                          </span>
                        </td>
                        <td class="col-notes">${r.notes ? escapeHtml(r.notes) : '<span class="muted">—</span>'}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        `
        : '';

    return `
      <div class="day-page ${isLastPage ? '' : 'page-break'}">
        <div class="doc-header">
          <div>
            <div class="brand-tag">GRUPO SBF • ESCALA DIÁRIA</div>
            <h1 class="doc-title">PROGRAMAÇÃO DO DIA — ${escapeHtml(activeDepartment ? activeDepartment.name.toUpperCase() : 'TODOS OS SETORES')}</h1>
            <div class="doc-sub">${escapeHtml(storeLabel)}</div>
          </div>
          <div class="date-box">
            <div class="date-main">${escapeHtml(formattedDateShort(dateStr))}</div>
            <div class="date-sub">${escapeHtml(formattedDateFull(dateStr))}</div>
          </div>
        </div>

        <div class="meta-bar">
          <div><strong>Time / Setor:</strong> ${escapeHtml(deptLabel)}</div>
          <div><strong>Posto na Loja:</strong> ${escapeHtml(sectorFilterLabel)}</div>
          <div><strong>Regime:</strong> Escala 5x2 CLT</div>
        </div>

        <div class="kpi-grid">
          <div class="kpi kpi-total">
            <div class="kpi-label">Em Trabalho</div>
            <div class="kpi-val">${dayData.workingRows.length}</div>
          </div>
          <div class="kpi kpi-ab">
            <div class="kpi-label">Manhã / Abertura</div>
            <div class="kpi-val">${dayData.aberturaCount}</div>
          </div>
          <div class="kpi kpi-fe">
            <div class="kpi-label">Fechamento</div>
            <div class="kpi-val">${dayData.fechamentoCount}</div>
          </div>
          <div class="kpi kpi-off">
            <div class="kpi-label">Folgas / Ausências</div>
            <div class="kpi-val">${dayData.offRows.length}</div>
          </div>
        </div>

        ${sectionsHtml}
        ${offHtml}

        <div class="doc-footer">
          <div>
            Emitido em ${escapeHtml(issuedAt)} • Gestor de Escala CLT — Grupo SBF<br/>
            * Horários destacados em amarelo representam jornadas ajustadas especificamente para esta data.
          </div>
          <div class="sig-line">
            Liderança / Gerência da Loja
          </div>
        </div>
      </div>
    `;
  };

  const buildDailyPagesPdfHtml = (dates: string[], watermarkSrc: string): string => {
    const issuedAt = format(new Date(), 'dd/MM/yyyy HH:mm', { locale: ptBR });
    const titleSuffix =
      dates.length === 1
        ? dates[0]
        : `${dates[0]}_a_${dates[dates.length - 1]}`;
    const docTitle = `Escala_Diaria_${(storeCode || 'SBF').replace(/[^a-zA-Z0-9_-]/g, '_')}_${titleSuffix}${
      activeDepartment ? `_${activeDepartment.name.replace(/[^a-zA-Z0-9_-]/g, '_')}` : ''
    }`;

    const pagesHtml = dates
      .map((ds, idx) => renderDailyPageBody(ds, issuedAt, idx === dates.length - 1))
      .join('');

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      margin: 0;
      padding: 0;
      font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 11px;
      line-height: 1.35;
    }
    .page-break { page-break-after: always; break-after: page; }
    .doc-header {
      background: #0f172a;
      color: #ffffff;
      border-bottom: 4px solid #dc2626;
      border-radius: 6px;
      padding: 12px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 10px;
    }
    .brand-tag {
      display: inline-block;
      background: #dc2626;
      color: #ffffff;
      font-weight: 800;
      font-size: 9px;
      letter-spacing: 0.08em;
      padding: 2px 7px;
      border-radius: 3px;
      margin-bottom: 4px;
    }
    .doc-title { font-size: 16px; font-weight: 800; margin: 0; letter-spacing: 0.02em; }
    .doc-sub { font-size: 10.5px; color: #e2e8f0; margin-top: 2px; }
    .date-box {
      text-align: right;
      background: #1e293b;
      border: 1.5px solid #475569;
      border-radius: 6px;
      padding: 7px 12px;
      min-width: 190px;
    }
    .date-main { font-size: 15px; font-weight: 800; color: #fbbf24; }
    .date-sub { font-size: 9.5px; color: #f8fafc; margin-top: 2px; }
    .meta-bar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #94a3b8;
      border-radius: 5px;
      padding: 7px 10px;
      margin-bottom: 10px;
      font-size: 10px;
    }
    .meta-bar strong { color: #0f172a; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px; }
    .kpi { border: 1.2px solid #94a3b8; border-radius: 5px; padding: 6px 10px; text-align: center; background: #ffffff; }
    .kpi-label { font-size: 9px; font-weight: 700; text-transform: uppercase; color: #475569; letter-spacing: 0.04em; }
    .kpi-val { font-size: 16px; font-weight: 800; margin-top: 1px; }
    .kpi-total { border-color: #334155; background: #f1f5f9; }
    .kpi-total .kpi-val { color: #0f172a; }
    .kpi-ab { border-color: #d97706; background: #fffbeb; }
    .kpi-ab .kpi-val { color: #92400e; }
    .kpi-fe { border-color: #0284c7; background: #f0f9ff; }
    .kpi-fe .kpi-val { color: #075985; }
    .kpi-off { border-color: #16a34a; background: #f0fdf4; }
    .kpi-off .kpi-val { color: #166534; }
    .section-block { margin-bottom: 11px; page-break-inside: auto; }
    .sec-header {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 6px 10px;
      border-radius: 4px 4px 0 0;
      border: 1px solid #334155;
      border-bottom: none;
    }
    .sec-amber { background: #fef3c7; color: #78350f; border-color: #d97706; }
    .sec-blue { background: #dbeafe; color: #1e3a8a; border-color: #2563eb; }
    .sec-slate { background: #1e293b; color: #ffffff; border-color: #0f172a; }
    .sec-off { background: #e2e8f0; color: #0f172a; border-color: #64748b; }
    table { width: 100%; border-collapse: collapse; border: 1px solid #475569; }
    thead th {
      background: #0f172a;
      color: #ffffff;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 5.5px 6px;
      border: 1px solid #334155;
      text-align: left;
    }
    tbody td { padding: 5.5px 6px; border: 1px solid #94a3b8; vertical-align: middle; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tbody tr { page-break-inside: avoid; }
    .col-num { text-align: center; font-weight: 700; color: #334155; font-family: Consolas, monospace; }
    .emp-name { font-weight: 700; font-size: 11px; color: #0f172a; }
    .emp-meta { font-size: 9px; color: #475569; margin-top: 1px; }
    .mat { color: #b91c1c; font-weight: 700; font-family: Consolas, monospace; }
    .col-dept { font-size: 9.5px; font-weight: 600; color: #1e293b; }
    .col-period { text-align: center; }
    .pill { display: inline-block; padding: 2px 6px; border-radius: 3px; font-size: 8.5px; font-weight: 800; letter-spacing: 0.04em; }
    .pill-ab { background: #fef3c7; color: #78350f; border: 1px solid #d97706; }
    .pill-fe { background: #dbeafe; color: #1e3a8a; border: 1px solid #2563eb; }
    .sector-pill { display: inline-block; background: #e0f2fe; color: #0c4a6e; border: 1px solid #0284c7; border-radius: 3px; padding: 1.5px 5px; font-size: 9px; font-weight: 700; }
    .col-time { text-align: center; font-family: Consolas, 'Courier New', monospace; font-size: 11px; color: #0f172a; }
    .col-break { text-align: center; font-family: Consolas, 'Courier New', monospace; font-size: 9.8px; color: #334155; }
    .time-custom { background: #fef9c3 !important; color: #713f12 !important; }
    .tag-custom { font-size: 7.5px; font-weight: 700; color: #92400e; font-family: 'Segoe UI', Arial, sans-serif; margin-top: 1px; }
    .tag-sector { font-size: 7.5px; font-weight: 700; color: #0369a1; margin-top: 2px; }
    .col-notes { font-size: 9.5px; color: #334155; }
    .col-sign { height: 22px; }
    .status-badge { display: inline-block; padding: 2px 7px; border-radius: 4px; font-size: 9px; font-weight: 700; }
    .muted { color: #94a3b8; }
    .empty-box { border: 1.5px dashed #94a3b8; border-radius: 6px; padding: 18px; text-align: center; color: #334155; background: #f8fafc; margin-bottom: 12px; }
    .doc-footer {
      margin-top: 14px;
      padding-top: 10px;
      border-top: 1.5px solid #94a3b8;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 20px;
      font-size: 9px;
      color: #475569;
      page-break-inside: avoid;
    }
    .sig-line { width: 230px; border-top: 1px solid #0f172a; padding-top: 4px; text-align: center; font-weight: 700; color: #0f172a; }
    /* WATERMARK TEMPORÁRIA — ZEPHYRA */
    .pdf-watermark {
      position: fixed;
      top: 50%;
      left: 50%;
      width: 115mm;
      height: 115mm;
      margin-top: -57.5mm;
      margin-left: -57.5mm;
      pointer-events: none;
      z-index: 9999;
    }
    .pdf-watermark img {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: contain;
      border-radius: 50%;
    }
  </style>
</head>
<body>
  <div class="pdf-watermark"><img src="${escapeHtml(watermarkSrc)}" alt="" /></div>
  ${pagesHtml}
</body>
</html>`;
  };

  // --- CONSTRUIR HTML DO QUADRO SEMANAL (SEG A DOM — A4 PAISAGEM) ---
  const buildWeeklyGridPdfHtml = (watermarkSrc: string): string => {
    const issuedAt = format(new Date(), 'dd/MM/yyyy HH:mm', { locale: ptBR });
    const storeLabel = `${storeName || 'Loja Grupo SBF'}${storeCode ? ` (${storeCode})` : ''}`;
    const deptLabel = activeDepartment
      ? `${activeDepartment.name}${activeDepartment.leaderName ? ` • Liderança: ${activeDepartment.leaderName}` : ''}`
      : 'Todos os Times da Loja';
    const sectorFilterLabel =
      selectedWorkSector === '__UNASSIGNED__'
        ? 'Sem setor definido'
        : selectedWorkSector || 'Todos os Postos / Setores';

    const firstDate = effectiveWeekDates[0] || selectedDateStr;
    const lastDate = effectiveWeekDates[effectiveWeekDates.length - 1] || firstDate;
    const rangeLabel = `${formattedDateShort(firstDate)} a ${formattedDateShort(lastDate)}`;

    const docTitle = `Escala_Semanal_${(storeCode || 'SBF').replace(/[^a-zA-Z0-9_-]/g, '_')}_${firstDate}_a_${lastDate}${
      activeDepartment ? `_${activeDepartment.name.replace(/[^a-zA-Z0-9_-]/g, '_')}` : ''
    }`;

    const dayHeadersHtml = effectiveWeekDates
      .map((ds) => {
        const dt = parseISO(ds);
        const wday = format(dt, 'EEE', { locale: ptBR }).replace('.', '').toUpperCase();
        const ddmm = `${ds.slice(8, 10)}/${ds.slice(5, 7)}`;
        const isSun = dt.getDay() === 0;
        const holiday = getStoreClosedHoliday(ds);
        return `<th class="day-th ${isSun ? 'th-sun' : ''} ${holiday ? 'th-hol' : ''}">
          <div>${holiday ? escapeHtml(holiday.shortLabel) : wday}</div>
          <div class="th-date">${ddmm}</div>
        </th>`;
      })
      .join('');

    const showPeriodDividers = groupMode === 'period';
    let lastPeriod: 'abertura' | 'fechamento' | null = null;
    const colSpanAll = 2 + effectiveWeekDates.length;

    const rowsHtml = weeklyEmployees
      .map((emp, idx) => {
        const empPeriod = classifyShiftPeriod(emp);
        let dividerHtml = '';
        if (showPeriodDividers && empPeriod !== lastPeriod) {
          lastPeriod = empPeriod;
          dividerHtml = `<tr class="divider-row ${empPeriod === 'abertura' ? 'div-ab' : 'div-fe'}">
            <td colspan="${colSpanAll}">
              ${empPeriod === 'abertura' ? '☀ TURNO MANHÃ / ABERTURA' : '☾ TURNO FECHAMENTO'}
            </td>
          </tr>`;
        }

        const empEntry = emp.entryTime || '08:00';
        const empBreak = emp.breakTime || '12:00 - 13:00';
        const empExit = emp.exitTime || '17:48';
        const deptName = deptNameById.get(emp.departmentId) || emp.departmentName || '';

        const cellsHtml = effectiveWeekDates
          .map((ds) => {
            const holiday = getStoreClosedHoliday(ds);
            const sh = shiftLookup.get(`${emp.id}_${ds}`);
            const status: ShiftStatus = sh?.status || (holiday ? 'FOLGA' : 'TRABALHO');
            const st = STATUS_PRINT_STYLE[status] || STATUS_PRINT_STYLE.TRABALHO;
            const isWork = status === 'TRABALHO';
            const hasCustomHours =
              isWork && Boolean(sh?.entryTime || sh?.breakTime || sh?.exitTime);
            const hasCustomSector = isWork && Boolean(sh?.workSector);
            const effEntry = hasCustomHours && sh?.entryTime ? sh.entryTime : empEntry;
            const effBreak = hasCustomHours && sh?.breakTime ? sh.breakTime : empBreak;
            const effExit = hasCustomHours && sh?.exitTime ? sh.exitTime : empExit;
            const effSector = hasCustomSector && sh?.workSector ? sh.workSector : emp.workSector || '';

            if (!isWork) {
              return `<td class="day-cell">
                <span class="badge" style="background:${st.bg};color:${st.color};border:1.3px solid ${st.border};">
                  ${st.code}
                </span>
                <div class="off-sub">${escapeHtml(st.label.split(' ')[0])}</div>
              </td>`;
            }

            return `<td class="day-cell ${hasCustomHours ? 'cell-custom' : ''}">
              <div class="cell-hours">${escapeHtml(effEntry)}–${escapeHtml(effExit)}</div>
              <div class="cell-break">Int: ${escapeHtml(effBreak)}</div>
              ${effSector ? `<div class="cell-sector ${hasCustomSector ? 'cell-sector-custom' : ''}">${escapeHtml(shortenSector(effSector))}</div>` : ''}
            </td>`;
          })
          .join('');

        return `${dividerHtml}
          <tr>
            <td class="num-td">${idx + 1}</td>
            <td class="emp-td">
              <div class="emp-name">${escapeHtml(emp.name)}</div>
              <div class="emp-meta">
                <span class="mat">${escapeHtml(emp.matricula)}</span>
                ${emp.role ? ` • ${escapeHtml(emp.role)}` : ''}
                ${!selectedDeptId && deptName ? ` • <strong>${escapeHtml(deptName)}</strong>` : ''}
              </div>
              ${emp.workSector ? `<div class="emp-sec">Posto fixo: ${escapeHtml(emp.workSector)}</div>` : ''}
            </td>
            ${cellsHtml}
          </tr>`;
      })
      .join('');

    const footerTotalCells = weeklyDailyTotals
      .map((t) => `<td class="foot-val">${t.holiday && t.total === 0 ? 'Fech.' : t.total}</td>`)
      .join('');
    const footerAbCells = weeklyDailyTotals
      .map((t) => `<td class="foot-val foot-ab">${t.holiday && t.total === 0 ? '—' : t.abertura}</td>`)
      .join('');
    const footerFeCells = weeklyDailyTotals
      .map((t) => `<td class="foot-val foot-fe">${t.holiday && t.total === 0 ? '—' : t.fechamento}</td>`)
      .join('');

    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      margin: 0;
      padding: 0;
      font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 10px;
      line-height: 1.3;
    }
    .doc-header {
      background: #0f172a;
      color: #ffffff;
      border-bottom: 4px solid #dc2626;
      border-radius: 6px;
      padding: 10px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 8px;
    }
    .brand-tag {
      display: inline-block;
      background: #dc2626;
      color: #ffffff;
      font-weight: 800;
      font-size: 8.5px;
      letter-spacing: 0.08em;
      padding: 2px 7px;
      border-radius: 3px;
      margin-bottom: 3px;
    }
    .doc-title { font-size: 15px; font-weight: 800; margin: 0; }
    .doc-sub { font-size: 10px; color: #e2e8f0; margin-top: 2px; }
    .range-box {
      text-align: right;
      background: #1e293b;
      border: 1.5px solid #475569;
      border-radius: 6px;
      padding: 6px 12px;
    }
    .range-main { font-size: 13.5px; font-weight: 800; color: #fbbf24; }
    .range-sub { font-size: 9px; color: #f8fafc; margin-top: 2px; }
    .meta-bar {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      background: #f8fafc;
      border: 1px solid #94a3b8;
      border-radius: 5px;
      padding: 6px 10px;
      margin-bottom: 8px;
      font-size: 9.5px;
    }
    table { width: 100%; border-collapse: collapse; border: 1.2px solid #334155; }
    thead th {
      background: #0f172a;
      color: #ffffff;
      padding: 6px 5px;
      border: 1px solid #334155;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
    }
    .day-th { text-align: center; min-width: 92px; }
    .th-date { font-size: 10.5px; font-weight: 800; color: #f8fafc; margin-top: 1px; }
    .th-sun { background: #7f1d1d !important; color: #fef2f2 !important; }
    .th-hol { background: #78350f !important; color: #fef3c7 !important; }
    tbody td { border: 1px solid #94a3b8; padding: 4.5px 5px; vertical-align: middle; }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tbody tr { page-break-inside: avoid; }
    .divider-row td {
      font-size: 9.5px;
      font-weight: 800;
      letter-spacing: 0.05em;
      padding: 5px 8px;
      text-transform: uppercase;
    }
    .div-ab td { background: #fef3c7 !important; color: #78350f !important; border-top: 1.5px solid #d97706 !important; border-bottom: 1.5px solid #d97706 !important; }
    .div-fe td { background: #dbeafe !important; color: #1e3a8a !important; border-top: 1.5px solid #2563eb !important; border-bottom: 1.5px solid #2563eb !important; }
    .num-td { text-align: center; width: 24px; font-weight: 700; color: #334155; font-family: Consolas, monospace; }
    .emp-td { min-width: 190px; max-width: 230px; }
    .emp-name { font-weight: 700; font-size: 10.5px; color: #0f172a; }
    .emp-meta { font-size: 8.5px; color: #475569; margin-top: 1px; }
    .mat { color: #b91c1c; font-weight: 700; font-family: Consolas, monospace; }
    .emp-sec { font-size: 8.5px; color: #0369a1; font-weight: 700; margin-top: 2px; }
    .day-cell { text-align: center; }
    .cell-custom { background: #fef9c3 !important; }
    .cell-hours { font-family: Consolas, monospace; font-size: 10px; font-weight: 800; color: #0f172a; }
    .cell-break { font-family: Consolas, monospace; font-size: 8px; color: #475569; margin-top: 1px; }
    .cell-sector {
      display: inline-block;
      margin-top: 2px;
      padding: 1px 4px;
      border-radius: 3px;
      background: #e0f2fe;
      color: #0c4a6e;
      border: 0.8px solid #0284c7;
      font-size: 7.8px;
      font-weight: 700;
    }
    .cell-sector-custom { background: #bae6fd; border-color: #0369a1; }
    .badge {
      display: inline-block;
      min-width: 26px;
      padding: 2px 6px;
      border-radius: 4px;
      font-family: Consolas, monospace;
      font-size: 10px;
      font-weight: 800;
    }
    .off-sub { font-size: 7.8px; color: #475569; font-weight: 600; margin-top: 2px; }
    tfoot td { border: 1px solid #475569; padding: 5px; font-weight: 800; font-size: 9.5px; }
    .foot-label { background: #e2e8f0; color: #0f172a; text-align: left; }
    .foot-label-ab { background: #fef3c7; color: #78350f; }
    .foot-label-fe { background: #dbeafe; color: #1e3a8a; }
    .foot-val { text-align: center; font-family: Consolas, monospace; font-size: 10.5px; background: #f1f5f9; color: #0f172a; }
    .foot-ab { background: #fffbeb; color: #92400e; }
    .foot-fe { background: #f0f9ff; color: #075985; }
    .doc-footer {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1.5px solid #94a3b8;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      font-size: 8.5px;
      color: #475569;
      page-break-inside: avoid;
    }
    .sig-line { width: 220px; border-top: 1px solid #0f172a; padding-top: 3px; text-align: center; font-weight: 700; color: #0f172a; }
    /* WATERMARK TEMPORÁRIA — ZEPHYRA */
    .pdf-watermark {
      position: fixed;
      top: 50%;
      left: 50%;
      width: 115mm;
      height: 115mm;
      margin-top: -57.5mm;
      margin-left: -57.5mm;
      pointer-events: none;
      z-index: 9999;
    }
    .pdf-watermark img {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: contain;
      border-radius: 50%;
    }
  </style>
</head>
<body>
  <div class="pdf-watermark"><img src="${escapeHtml(watermarkSrc)}" alt="" /></div>
  <div class="doc-header">
    <div>
      <div class="brand-tag">GRUPO SBF • ESCALA SEMANAL (SEGUNDA A DOMINGO)</div>
      <h1 class="doc-title">ESCALA DA SEMANA — ${escapeHtml(activeDepartment ? activeDepartment.name.toUpperCase() : 'TODOS OS SETORES')}</h1>
      <div class="doc-sub">${escapeHtml(storeLabel)}</div>
    </div>
    <div class="range-box">
      <div class="range-main">${escapeHtml(rangeLabel)}</div>
      <div class="range-sub">${effectiveWeekDates.length} dia(s) selecionado(s) • ${weeklyEmployees.length} colaborador(es)</div>
    </div>
  </div>

  <div class="meta-bar">
    <div><strong>Time / Setor:</strong> ${escapeHtml(deptLabel)}</div>
    <div><strong>Posto na Loja:</strong> ${escapeHtml(sectorFilterLabel)}</div>
    <div><strong>Legenda:</strong> F = Folga • FD = Folga Domingo • FE = Férias • A = Atestado • AF = Afastamento • Amarelo = Horário ajustado no dia</div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:24px;text-align:center;">#</th>
        <th style="text-align:left;">Colaborador</th>
        ${dayHeadersHtml}
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="2" class="foot-label">Total Em Trabalho</td>
        ${footerTotalCells}
      </tr>
      <tr>
        <td colspan="2" class="foot-label foot-label-ab">☀ Manhã / Abertura</td>
        ${footerAbCells}
      </tr>
      <tr>
        <td colspan="2" class="foot-label foot-label-fe">☾ Fechamento</td>
        ${footerFeCells}
      </tr>
    </tfoot>
  </table>

  <div class="doc-footer">
    <div>Emitido em ${escapeHtml(issuedAt)} • Gestor de Escala CLT — Grupo SBF • Conformidade CLT 5x2</div>
    <div class="sig-line">Liderança / Gerência da Loja</div>
  </div>
</body>
</html>`;
  };

  const handlePrintOrSavePdf = async () => {
    const watermarkSrc = await getPdfWatermarkDataUrl(0.14);
    const html =
      scopeMode === 'day'
        ? buildDailyPagesPdfHtml([selectedDateStr], watermarkSrc)
        : weeklyLayout === 'daily_pages'
        ? buildDailyPagesPdfHtml(effectiveWeekDates, watermarkSrc)
        : buildWeeklyGridPdfHtml(watermarkSrc);

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.left = '-9999px';
    iframe.style.top = '0';
    iframe.style.width = '1100px';
    iframe.style.height = '1400px';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    let printed = false;
    const triggerPrint = () => {
      if (printed) return;
      printed = true;
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 1500);
      }
    };

    const wmImg = doc.querySelector('.pdf-watermark img') as HTMLImageElement | null;
    if (wmImg && !wmImg.complete) {
      wmImg.onload = () => setTimeout(triggerPrint, 120);
      wmImg.onerror = () => setTimeout(triggerPrint, 120);
      setTimeout(triggerPrint, 800);
    } else {
      setTimeout(triggerPrint, 250);
    }
  };

  const dayOptions = Array.from({ length: daysInMonth }, (_, i) => {
    const d = i + 1;
    const ds = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const wday = format(parseISO(ds), 'EEE', { locale: ptBR }).replace('.', '');
    const holiday = getStoreClosedHoliday(ds);
    return {
      day: d,
      label: `Dia ${String(d).padStart(2, '0')}/${String(month).padStart(2, '0')} (${wday.toUpperCase()})${
        holiday ? ` — ${holiday.shortLabel}` : ''
      }`
    };
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150 no-print">
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* HEADER */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#252B35] bg-[#11161D]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/35 flex items-center justify-center">
              <FileDown className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                Gerar PDF — Semana (Seg a Dom) ou Escala Diária
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                {storeName || 'Filial SBF'} ({storeCode || 'SBF'}) • Filtre por Time/Setor e escolha a semana inteira ou dias específicos
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#9CA3AF] hover:text-[#F5F7FA] hover:bg-[#161D27] rounded-xl transition"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* SELETOR DE MODO: SEMANA (SEG–DOM) OU DIA ÚNICO */}
        <div className="px-5 pt-4 pb-3 border-b border-[#252B35] bg-[#0B0F15] space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setScopeMode('week')}
              className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
                scopeMode === 'week'
                  ? 'bg-[#38BDF8]/15 border-[#38BDF8] text-[#F5F7FA]'
                  : 'bg-[#11161D] border-[#252B35] text-[#9CA3AF] hover:text-white'
              }`}
            >
              <CalendarRange className={`w-5 h-5 shrink-0 ${scopeMode === 'week' ? 'text-[#38BDF8]' : 'text-[#6B7280]'}`} />
              <div>
                <div className="text-xs font-bold">PDF da Semana (Segunda a Domingo)</div>
                <div className="text-[10.5px] opacity-80">
                  Escolha a semana e os dias desejados — em quadro semanal ou 1 folha por dia
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setScopeMode('day')}
              className={`flex items-center gap-3 p-3 rounded-xl border text-left transition ${
                scopeMode === 'day'
                  ? 'bg-[#FFC400]/15 border-[#FFC400] text-[#F5F7FA]'
                  : 'bg-[#11161D] border-[#252B35] text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Calendar className={`w-5 h-5 shrink-0 ${scopeMode === 'day' ? 'text-[#FFC400]' : 'text-[#6B7280]'}`} />
              <div>
                <div className="text-xs font-bold">PDF de um Único Dia (Escala Diária)</div>
                <div className="text-[10.5px] opacity-80">
                  Folha individual de 1 dia com horários, intervalos, postos e folgas
                </div>
              </div>
            </button>
          </div>

          {/* FILTROS PRINCIPAIS */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* 1. PERÍODO (SEMANA OU DIA) */}
            {scopeMode === 'week' ? (
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] flex items-center gap-1.5">
                  <CalendarRange className="w-3.5 h-3.5 text-[#38BDF8]" />
                  1. Escolha a Semana (Seg–Dom)
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSelectWeek(Math.max(0, selectedWeekIndex - 1))}
                    disabled={selectedWeekIndex <= 0}
                    className="p-2 rounded-xl bg-[#11161D] border border-[#252B35] text-[#9CA3AF] hover:text-white disabled:opacity-40 transition"
                    title="Semana anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <select
                    value={selectedWeekIndex}
                    onChange={(e) => handleSelectWeek(Number(e.target.value))}
                    className="flex-1 px-2.5 py-2 text-xs font-semibold bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl focus:outline-none focus:border-[#38BDF8]"
                  >
                    {monthWeeks.map((w) => (
                      <option key={w.index} value={w.index} className="bg-[#11161D]">
                        {w.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      handleSelectWeek(Math.min(monthWeeks.length - 1, selectedWeekIndex + 1))
                    }
                    disabled={selectedWeekIndex >= monthWeeks.length - 1}
                    className="p-2 rounded-xl bg-[#11161D] border border-[#252B35] text-[#9CA3AF] hover:text-white disabled:opacity-40 transition"
                    title="Próxima semana"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#FFC400]" />
                  1. Dia da Escala
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedDay((d) => Math.max(1, d - 1))}
                    disabled={clampedDay <= 1}
                    className="p-2 rounded-xl bg-[#11161D] border border-[#252B35] text-[#9CA3AF] hover:text-white disabled:opacity-40 transition"
                    title="Dia anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <select
                    value={clampedDay}
                    onChange={(e) => setSelectedDay(Number(e.target.value))}
                    className="flex-1 px-3 py-2 text-xs font-semibold bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl focus:outline-none focus:border-[#38BDF8]"
                  >
                    {dayOptions.map((opt) => (
                      <option key={opt.day} value={opt.day} className="bg-[#11161D]">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setSelectedDay((d) => Math.min(daysInMonth, d + 1))}
                    disabled={clampedDay >= daysInMonth}
                    className="p-2 rounded-xl bg-[#11161D] border border-[#252B35] text-[#9CA3AF] hover:text-white disabled:opacity-40 transition"
                    title="Próximo dia"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* 2. FILTRO POR TIME / SETOR */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#E31B23]" />
                2. Filtrar por Time / Setor
              </label>
              <select
                value={selectedDeptId}
                onChange={(e) => setSelectedDeptId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl focus:outline-none focus:border-[#38BDF8]"
              >
                <option value="" className="bg-[#11161D]">
                  Todos os Times da Loja ({storeEmployees.length})
                </option>
                {departments.map((d) => {
                  const cnt = storeEmployees.filter((e) => e.departmentId === d.id).length;
                  return (
                    <option key={d.id} value={d.id} className="bg-[#11161D]">
                      {d.name} ({cnt})
                    </option>
                  );
                })}
              </select>
            </div>

            {/* 3. FILTRO POR POSTO NA LOJA */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF] flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#00C781]" />
                3. Posto na Loja (Opcional)
              </label>
              <select
                value={selectedWorkSector}
                onChange={(e) => setSelectedWorkSector(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl focus:outline-none focus:border-[#38BDF8]"
              >
                <option value="" className="bg-[#11161D]">
                  Todos os Postos / Setores na Loja
                </option>
                {availableSectors.map((sec) => (
                  <option key={sec} value={sec} className="bg-[#11161D]">
                    {sec}
                  </option>
                ))}
                <option value="__UNASSIGNED__" className="bg-[#11161D]">
                  Sem posto definido
                </option>
              </select>
            </div>
          </div>

          {/* SELEÇÃO DOS DIAS DA SEMANA (SEG A DOM) + FORMATO SEMANAL */}
          {scopeMode === 'week' && activeWeek && (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3 rounded-xl bg-[#11161D] border border-[#252B35]">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-[#9CA3AF]">
                  <span>Escolher dias da semana (Seg a Dom):</span>
                  <button
                    type="button"
                    onClick={() => setSelectedWeekDates(activeWeek.dates)}
                    className="text-[#38BDF8] hover:underline"
                  >
                    Marcar todos
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeWeek.dates.map((ds) => {
                    const isChecked = effectiveWeekDates.includes(ds);
                    const wday = format(parseISO(ds), 'EEE', { locale: ptBR })
                      .replace('.', '')
                      .toUpperCase();
                    const dd = ds.slice(8, 10);
                    return (
                      <button
                        key={ds}
                        type="button"
                        onClick={() => toggleWeekDate(ds)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition flex items-center gap-1.5 ${
                          isChecked
                            ? 'bg-[#38BDF8]/15 border-[#38BDF8] text-[#F5F7FA]'
                            : 'bg-[#0D1117] border-[#252B35] text-[#6B7280] hover:text-[#9CA3AF]'
                        }`}
                      >
                        <span>{wday}</span>
                        <span className="font-mono opacity-90">{dd}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#9CA3AF]">Formato do PDF semanal:</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWeeklyLayout('grid')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                      weeklyLayout === 'grid'
                        ? 'bg-[#00C781]/15 border-[#00C781] text-[#00C781]'
                        : 'bg-[#0D1117] border-[#252B35] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>Quadro Semanal (Seg–Dom)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeeklyLayout('daily_pages')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                      weeklyLayout === 'daily_pages'
                        ? 'bg-[#FFC400]/15 border-[#FFC400] text-[#FFC400]'
                        : 'bg-[#0D1117] border-[#252B35] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Folhas Diárias (1 pág./dia)</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* OPÇÕES DE ORGANIZAÇÃO */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#9CA3AF] font-semibold mr-1">Organizar:</span>
              <button
                type="button"
                onClick={() => setGroupMode('period')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                  groupMode === 'period'
                    ? 'bg-[#FFC400]/15 text-[#FFC400] border-[#FFC400]'
                    : 'bg-[#11161D] text-[#9CA3AF] border-[#252B35] hover:text-white'
                }`}
              >
                Manhã / Fechamento
              </button>
              <button
                type="button"
                onClick={() => setGroupMode('sector')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                  groupMode === 'sector'
                    ? 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]'
                    : 'bg-[#11161D] text-[#9CA3AF] border-[#252B35] hover:text-white'
                }`}
              >
                Por Posto na Loja
              </button>
              <button
                type="button"
                onClick={() => setGroupMode('order')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                  groupMode === 'order'
                    ? 'bg-[#00C781]/15 text-[#00C781] border-[#00C781]'
                    : 'bg-[#11161D] text-[#9CA3AF] border-[#252B35] hover:text-white'
                }`}
              >
                Ordem da Escala
              </button>
            </div>

            {(scopeMode === 'day' || weeklyLayout === 'daily_pages') && (
              <div className="flex flex-wrap items-center gap-4 text-xs text-[#9CA3AF]">
                <button
                  type="button"
                  onClick={() => setIncludeOffList((v) => !v)}
                  className="flex items-center gap-1.5 hover:text-white transition"
                >
                  {includeOffList ? (
                    <CheckSquare className="w-4 h-4 text-[#00C781]" />
                  ) : (
                    <Square className="w-4 h-4 text-[#6B7280]" />
                  )}
                  <span>Mostrar Folgas/Ausências</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIncludeSignCol((v) => !v)}
                  className="flex items-center gap-1.5 hover:text-white transition"
                >
                  {includeSignCol ? (
                    <CheckSquare className="w-4 h-4 text-[#38BDF8]" />
                  ) : (
                    <Square className="w-4 h-4 text-[#6B7280]" />
                  )}
                  <span>Coluna de Visto/Assinatura</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* PRÉVIA AO VIVO */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isLoadingStoreData ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
              <RefreshCw className="w-4 h-4 animate-spin text-[#38BDF8]" />
              <span>Carregando escala completa...</span>
            </div>
          ) : scopeMode === 'week' ? (
            /* PRÉVIA DA SEMANA (SEG–DOM) */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-heading font-bold text-[#F5F7FA]">
                    {activeWeek?.label || 'Semana selecionada'}
                  </div>
                  <div className="text-xs text-[#9CA3AF]">
                    {effectiveWeekDates.length} dia(s) marcado(s) • {weeklyEmployees.length} colaborador(es) •{' '}
                    {weeklyLayout === 'grid'
                      ? 'Saída: Quadro Semanal A4 Paisagem'
                      : `Saída: ${effectiveWeekDates.length} folha(s) diária(s) A4 Retrato`}
                  </div>
                </div>
              </div>

              {weeklyEmployees.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-[#252B35] bg-[#11161D]/50 text-center text-xs text-[#9CA3AF]">
                  Nenhum colaborador encontrado com os filtros selecionados.
                </div>
              ) : (
                <div className="rounded-xl border border-[#252B35] overflow-hidden bg-[#11161D]">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="bg-[#0B0F15] text-[#9CA3AF] text-[10.5px] uppercase tracking-wider">
                          <th className="py-2.5 px-3 text-left min-w-[180px]">Colaborador</th>
                          {effectiveWeekDates.map((ds) => {
                            const dt = parseISO(ds);
                            const wday = format(dt, 'EEE', { locale: ptBR })
                              .replace('.', '')
                              .toUpperCase();
                            const isSun = dt.getDay() === 0;
                            return (
                              <th
                                key={ds}
                                className={`py-2.5 px-2 text-center min-w-[92px] ${
                                  isSun ? 'text-[#FF5252] bg-[#E31B23]/10' : ''
                                }`}
                              >
                                <div>{wday}</div>
                                <div className="font-mono text-[#F5F7FA]">{ds.slice(8, 10)}/{ds.slice(5, 7)}</div>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#252B35]/70">
                        {weeklyEmployees.map((emp) => {
                          const empEntry = emp.entryTime || '08:00';
                          const empExit = emp.exitTime || '17:48';
                          return (
                            <tr key={emp.id} className="hover:bg-[#161D27]/60">
                              <td className="py-2 px-3">
                                <div className="font-semibold text-[#F5F7FA] truncate max-w-[200px]">
                                  {emp.name}
                                </div>
                                <div className="text-[10px] text-[#9CA3AF]">
                                  <span className="font-mono text-[#E31B23]">{emp.matricula}</span>
                                  {emp.workSector ? ` • ${shortenSector(emp.workSector)}` : ''}
                                </div>
                              </td>
                              {effectiveWeekDates.map((ds) => {
                                const holiday = getStoreClosedHoliday(ds);
                                const sh = shiftLookup.get(`${emp.id}_${ds}`);
                                const status: ShiftStatus =
                                  sh?.status || (holiday ? 'FOLGA' : 'TRABALHO');
                                const info = SHIFT_LABELS[status] || SHIFT_LABELS.TRABALHO;
                                if (status !== 'TRABALHO') {
                                  return (
                                    <td key={ds} className="py-2 px-1.5 text-center">
                                      <span
                                        className={`inline-block px-2 py-0.5 rounded text-[10.5px] font-bold border ${info.bgClass} ${info.textClass}`}
                                      >
                                        {info.code}
                                      </span>
                                    </td>
                                  );
                                }
                                const hasCustom = Boolean(sh?.entryTime || sh?.exitTime);
                                const effEntry = sh?.entryTime || empEntry;
                                const effExit = sh?.exitTime || empExit;
                                const effSector = sh?.workSector || emp.workSector || '';
                                return (
                                  <td key={ds} className="py-1.5 px-1.5 text-center">
                                    <div
                                      className={`font-mono text-[10.5px] font-bold ${
                                        hasCustom ? 'text-[#FFC400]' : 'text-[#F5F7FA]'
                                      }`}
                                    >
                                      {effEntry}–{effExit}
                                    </div>
                                    {effSector && (
                                      <div className="text-[9.5px] text-[#38BDF8] truncate max-w-[88px] mx-auto">
                                        {shortenSector(effSector)}
                                      </div>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-[#0B0F15] font-bold text-[11px] border-t border-[#252B35]">
                          <td className="py-2 px-3 text-[#F5F7FA]">Em Trabalho (M / F)</td>
                          {weeklyDailyTotals.map((t) => (
                            <td key={t.dateStr} className="py-2 px-1.5 text-center font-mono">
                              <span className="text-[#F5F7FA]">{t.total}</span>
                              <span className="text-[9.5px] text-[#9CA3AF] block">
                                <span className="text-[#FFC400]">{t.abertura}M</span> /{' '}
                                <span className="text-[#38BDF8]">{t.fechamento}F</span>
                              </span>
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* PRÉVIA DO DIA ÚNICO */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-heading font-bold text-[#F5F7FA]">
                    {formattedDateFull(selectedDateStr)}
                  </div>
                  <div className="text-xs text-[#9CA3AF]">
                    {activeDepartment ? `Time: ${activeDepartment.name}` : 'Todos os Times da Loja'}
                    {selectedWorkSector
                      ? ` • Posto: ${selectedWorkSector === '__UNASSIGNED__' ? 'Sem posto definido' : selectedWorkSector}`
                      : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#11161D] border border-[#252B35] text-[#F5F7FA] font-semibold">
                    <Users className="w-3.5 h-3.5 text-[#00C781]" />
                    Em Trabalho: <strong className="font-mono">{singleDayData.workingRows.length}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFC400]/10 border border-[#FFC400]/30 text-[#FFC400] font-semibold">
                    <Sun className="w-3.5 h-3.5" />
                    Manhã: <strong className="font-mono">{singleDayData.aberturaCount}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#38BDF8]/10 border border-[#38BDF8]/30 text-[#38BDF8] font-semibold">
                    <Moon className="w-3.5 h-3.5" />
                    Fechamento: <strong className="font-mono">{singleDayData.fechamentoCount}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#00C781]/10 border border-[#00C781]/30 text-[#00C781] font-semibold">
                    Folgas/Aus.: <strong className="font-mono">{singleDayData.offRows.length}</strong>
                  </span>
                </div>
              </div>

              {singleDayData.sections.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-[#252B35] bg-[#11161D]/50 text-center text-xs text-[#9CA3AF]">
                  {singleDayData.holiday
                    ? `${singleDayData.holiday.name} — Loja Fechada nesta data.`
                    : 'Nenhum colaborador escalado para trabalho neste dia com os filtros selecionados.'}
                </div>
              ) : (
                <div className="space-y-4">
                  {singleDayData.sections.map((sec) => (
                    <div
                      key={sec.id}
                      className="rounded-xl border border-[#252B35] overflow-hidden bg-[#11161D]"
                    >
                      <div
                        className={`px-3.5 py-2 text-xs font-bold uppercase tracking-wider ${
                          sec.accent === 'amber'
                            ? 'bg-[#FFC400]/15 text-[#FFC400] border-b border-[#FFC400]/30'
                            : sec.accent === 'blue'
                            ? 'bg-[#38BDF8]/15 text-[#38BDF8] border-b border-[#38BDF8]/30'
                            : 'bg-[#161D27] text-[#F5F7FA] border-b border-[#252B35]'
                        }`}
                      >
                        {sec.title}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="bg-[#0B0F15] text-[#9CA3AF] text-[10.5px] uppercase tracking-wider">
                              <th className="py-2 px-3 text-left">Colaborador</th>
                              {!selectedDeptId && <th className="py-2 px-2 text-left">Time</th>}
                              <th className="py-2 px-2 text-left">Setor / Posto</th>
                              <th className="py-2 px-2 text-center">Entrada</th>
                              <th className="py-2 px-2 text-center">Intervalo</th>
                              <th className="py-2 px-2 text-center">Saída</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#252B35]/70">
                            {sec.rows.map((r) => (
                              <tr key={r.emp.id} className="hover:bg-[#161D27]/60">
                                <td className="py-2 px-3">
                                  <div className="font-semibold text-[#F5F7FA]">{r.emp.name}</div>
                                  <div className="text-[10.5px] text-[#9CA3AF]">
                                    <span className="font-mono text-[#E31B23]">{r.emp.matricula}</span>
                                    {r.emp.role ? ` • ${r.emp.role}` : ''}
                                  </div>
                                </td>
                                {!selectedDeptId && (
                                  <td className="py-2 px-2 text-[#9CA3AF]">{r.deptName}</td>
                                )}
                                <td className="py-2 px-2">
                                  {r.workSector ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-[#38BDF8]/10 text-[#38BDF8] border border-[#38BDF8]/30">
                                      {r.workSector}
                                      {r.hasCustomSector && ' ★'}
                                    </span>
                                  ) : (
                                    <span className="text-[#6B7280]">—</span>
                                  )}
                                </td>
                                <td
                                  className={`py-2 px-2 text-center font-mono font-bold ${
                                    r.hasCustomHours ? 'text-[#FFC400]' : 'text-[#F5F7FA]'
                                  }`}
                                >
                                  {r.entryTime}
                                  {r.hasCustomHours && (
                                    <Clock className="w-3 h-3 inline ml-1 text-[#FFC400]" />
                                  )}
                                </td>
                                <td className="py-2 px-2 text-center font-mono text-[#9CA3AF]">
                                  {r.breakTime}
                                </td>
                                <td
                                  className={`py-2 px-2 text-center font-mono font-bold ${
                                    r.hasCustomHours ? 'text-[#FFC400]' : 'text-[#F5F7FA]'
                                  }`}
                                >
                                  {r.exitTime}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {includeOffList && singleDayData.offRows.length > 0 && (
                <div className="rounded-xl border border-[#252B35] overflow-hidden bg-[#11161D]">
                  <div className="px-3.5 py-2 text-xs font-bold uppercase tracking-wider bg-[#161D27] text-[#9CA3AF] border-b border-[#252B35]">
                    Folgas e Ausências no Dia ({singleDayData.offRows.length})
                  </div>
                  <div className="p-3 flex flex-wrap gap-2">
                    {singleDayData.offRows.map((r) => {
                      const info = SHIFT_LABELS[r.status] || SHIFT_LABELS.FOLGA;
                      return (
                        <div
                          key={r.emp.id}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0D1117] border border-[#252B35] text-xs"
                        >
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${info.bgClass} ${info.textClass}`}
                          >
                            {info.code}
                          </span>
                          <span className="text-[#F5F7FA] font-medium">{r.emp.name}</span>
                          {!selectedDeptId && (
                            <span className="text-[10px] text-[#9CA3AF]">({r.deptName})</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* FOOTER AÇÕES */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-t border-[#252B35] bg-[#11161D]">
          <p className="text-[11px] text-[#9CA3AF]">
            {scopeMode === 'week' && weeklyLayout === 'grid'
              ? 'Layout A4 Paisagem (Quadro Seg–Dom) em alto contraste — escolha Salvar como PDF ou sua impressora.'
              : 'Layout A4 Retrato em alto contraste — escolha Salvar como PDF ou sua impressora.'}
          </p>
          <div className="flex items-center gap-2.5 self-end sm:self-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#9CA3AF] hover:text-white transition"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={handlePrintOrSavePdf}
              disabled={isLoadingStoreData || (scopeMode === 'week' && effectiveWeekDates.length === 0)}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B91C1C] text-white text-xs font-bold transition shadow-sm disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>
                {scopeMode === 'day'
                  ? `Gerar PDF do Dia ${String(clampedDay).padStart(2, '0')}/${String(month).padStart(2, '0')}`
                  : weeklyLayout === 'daily_pages'
                  ? `Gerar PDF (${effectiveWeekDates.length} Folhas Diárias)`
                  : `Gerar PDF da Semana (${effectiveWeekDates.length} dias)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
