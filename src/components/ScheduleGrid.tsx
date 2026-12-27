'use client';

import React, { useState } from 'react';
import {
  EmployeeInfo,
  ShiftEntry,
  ShiftStatus,
  CLTComplianceReport,
  SHIFT_LABELS,
  STORE_WORK_SECTORS,
  isAbsenceStatus,
  classifyShiftPeriod,
  classifyShiftPeriodForDay
} from '@/lib/types';
import { getStoreClosedHoliday } from '@/lib/holidays';
import {
  getDaysInMonth,
  format,
  parseISO,
  getDay
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Clock,
  Pencil,
  Sparkles,
  CalendarRange,
  Sun,
  Moon,
  MapPin,
  RotateCcw,
  GripVertical,
  ChevronUp,
  ChevronDown
} from 'lucide-react';

interface ScheduleGridProps {
  year: number;
  month: number;
  employees: EmployeeInfo[];
  shifts: ShiftEntry[];
  complianceReport: CLTComplianceReport | null;
  storeName?: string;
  storeCode?: string;
  teamName?: string;
  teamLeader?: string | null;
  isGenerating?: boolean;
  groupByShiftPeriod?: boolean;
  onUpdateShift: (
    employeeId: string,
    date: string,
    newStatus: ShiftStatus,
    notes?: string | null,
    range?: { startDate: string; endDate: string },
    customHours?: {
      entryTime?: string | null;
      breakTime?: string | null;
      exitTime?: string | null;
      workSector?: string | null;
    }
  ) => Promise<void>;
  onRegenerateSchedule?: () => Promise<void>;
  onEditEmployee?: (employee: EmployeeInfo) => void;
  onReorderEmployees?: (sourceEmployeeId: string, targetEmployeeId: string) => void;
}

const WEEKDAY_NAMES_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTH_NAMES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const DAILY_HOURS_PRESETS = [
  { label: '07:50–18:05', entry: '07:50', breakT: '12:00 - 13:00', exit: '18:05' },
  { label: '08:50–18:05', entry: '08:50', breakT: '13:00 - 14:00', exit: '18:05' },
  { label: '08:50–19:05', entry: '08:50', breakT: '13:00 - 14:00', exit: '19:05' },
  { label: '09:00–18:15', entry: '09:00', breakT: '13:00 - 14:00', exit: '18:15' },
  { label: '09:50–19:05', entry: '09:50', breakT: '14:00 - 15:00', exit: '19:05' },
  { label: '09:50–20:05', entry: '09:50', breakT: '14:00 - 15:00', exit: '20:05' },
  { label: '10:50–19:50', entry: '10:50', breakT: '14:30 - 15:30', exit: '19:50' },
  { label: '12:30–21:30', entry: '12:30', breakT: '16:00 - 17:00', exit: '21:30' },
  { label: '13:27–22:30', entry: '13:27', breakT: '17:00 - 18:00', exit: '22:30' },
  { label: '13:27–23:30', entry: '13:27', breakT: '17:00 - 18:00', exit: '23:30' },
  { label: '14:27–23:30', entry: '14:27', breakT: '18:00 - 19:00', exit: '23:30' }
];

function shortSectorLabel(sector: string): string {
  const s = sector.toLowerCase();
  if (s.includes('masculino')) return 'Masc.';
  if (s.includes('feminino')) return 'Fem.';
  if (s.includes('futebol')) return 'Fut.';
  if (s.includes('sala o')) return 'Sala O';
  if (s.includes('provador')) return 'Prov.';
  if (s.includes('caixa')) return 'Caixa';
  if (s.includes('oms')) return 'OMS';
  if (s.includes('retirada')) return 'Retir.';
  if (s.includes('rotativo')) return 'Rotat.';
  return sector.replace(/^Setor\s+/i, '').slice(0, 6);
}

export default function ScheduleGrid({
  year,
  month,
  employees,
  shifts,
  complianceReport,
  storeName,
  storeCode,
  teamName,
  teamLeader,
  isGenerating = false,
  groupByShiftPeriod = false,
  onUpdateShift,
  onRegenerateSchedule,
  onEditEmployee,
  onReorderEmployees
}: ScheduleGridProps) {
  const [selectedCell, setSelectedCell] = useState<{
    employeeId: string;
    date: string;
    currentStatus: ShiftStatus;
    notes?: string | null;
    employeeName: string;
    employeeHours?: string;
    employeeSector?: string | null;
    defaultEntry: string;
    defaultBreak: string;
    defaultExit: string;
    defaultSector: string;
  } | null>(null);
  const [cellNotes, setCellNotes] = useState('');
  const [pendingStatus, setPendingStatus] = useState<ShiftStatus | null>(null);
  const [dayEntryTime, setDayEntryTime] = useState('');
  const [dayBreakTime, setDayBreakTime] = useState('');
  const [dayExitTime, setDayExitTime] = useState('');
  const [dayWorkSector, setDayWorkSector] = useState('');
  const [rangeStartDate, setRangeStartDate] = useState('');
  const [rangeEndDate, setRangeEndDate] = useState('');
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [draggedEmpId, setDraggedEmpId] = useState<string | null>(null);
  const [dragOverEmpId, setDragOverEmpId] = useState<string | null>(null);

  const daysInMonth = getDaysInMonth(new Date(year, month - 1, 1));
  const daysArray = Array.from({ length: daysInMonth }, (_, i) => {
    const dayNum = i + 1;
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const dateObj = parseISO(dateStr);
    const dayOfWeek = getDay(dateObj); // 0 = Domingo
    const closedHoliday = getStoreClosedHoliday(dateStr);
    return {
      dayNum,
      dateStr,
      dayOfWeek,
      weekdayName: WEEKDAY_NAMES_PT[dayOfWeek],
      isSun: dayOfWeek === 0,
      isSat: dayOfWeek === 6,
      closedHoliday
    };
  });

  const shiftMap = new Map<string, ShiftEntry>();
  for (const s of shifts) {
    shiftMap.set(`${s.employeeId}_${s.date}`, s);
  }

  const displayRows = React.useMemo(() => {
    if (!groupByShiftPeriod) {
      return employees.map((emp, idx) => ({ type: 'emp' as const, emp, idx }));
    }
    const manha = employees.filter((e) => classifyShiftPeriod(e) === 'abertura');
    const fechamento = employees.filter((e) => classifyShiftPeriod(e) === 'fechamento');

    const rows: Array<
      | { type: 'header'; period: 'abertura' | 'fechamento'; count: number }
      | { type: 'emp'; emp: EmployeeInfo; idx: number }
    > = [];

    if (manha.length > 0) {
      rows.push({ type: 'header', period: 'abertura', count: manha.length });
      manha.forEach((emp, idx) => rows.push({ type: 'emp', emp, idx }));
    }
    if (fechamento.length > 0) {
      rows.push({ type: 'header', period: 'fechamento', count: fechamento.length });
      fechamento.forEach((emp, idx) => rows.push({ type: 'emp', emp, idx }));
    }
    return rows;
  }, [employees, groupByShiftPeriod]);

  const visibleEmpIds = React.useMemo(
    () =>
      displayRows
        .filter((r): r is { type: 'emp'; emp: EmployeeInfo; idx: number } => r.type === 'emp')
        .map((r) => r.emp.id),
    [displayRows]
  );

  const dailyCoverage = daysArray.map((day) => {
    let workingCount = 0;
    let aberturaCount = 0;
    let fechamentoCount = 0;
    for (const emp of employees) {
      const shift = shiftMap.get(`${emp.id}_${day.dateStr}`);
      if (shift && shift.status === 'TRABALHO') {
        workingCount++;
        if (classifyShiftPeriodForDay(emp, shift) === 'abertura') {
          aberturaCount++;
        } else {
          fechamentoCount++;
        }
      }
    }
    return {
      total: workingCount,
      abertura: aberturaCount,
      fechamento: fechamentoCount
    };
  });

  const computeRangeDaysCount = (startStr: string, endStr: string): number => {
    if (!startStr || !endStr || endStr < startStr) return 0;
    const [sy, sm, sd] = startStr.split('-').map(Number);
    const [ey, em, ed] = endStr.split('-').map(Number);
    const diffMs = Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd);
    return Math.floor(diffMs / 86400000) + 1;
  };

  const handleStatusChange = async (newStatus: ShiftStatus) => {
    if (!selectedCell) return;

    // Para Férias, Atestado e Afastamento, permite escolher Data de Início e Data de Fim antes de aplicar
    if (isAbsenceStatus(newStatus)) {
      setPendingStatus(newStatus);
      setRangeError(null);
      if (!rangeStartDate) setRangeStartDate(selectedCell.date);
      if (!rangeEndDate || rangeEndDate < (rangeStartDate || selectedCell.date)) {
        setRangeEndDate(rangeStartDate || selectedCell.date);
      }
      return;
    }

    // Para Trabalho (T), permite editar individualmente a jornada (Entrada, Intervalo e Saída) deste dia
    if (newStatus === 'TRABALHO') {
      setPendingStatus('TRABALHO');
      setRangeError(null);
      return;
    }

    setIsUpdating(true);
    try {
      await onUpdateShift(
        selectedCell.employeeId,
        selectedCell.date,
        newStatus,
        cellNotes.trim() || null,
        undefined,
        { entryTime: null, breakTime: null, exitTime: null, workSector: null }
      );
      setSelectedCell(null);
      setPendingStatus(null);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleSaveWorkDayShift = async () => {
    if (!selectedCell) return;
    const trimmedEntry = dayEntryTime.trim();
    const trimmedBreak = dayBreakTime.trim();
    const trimmedExit = dayExitTime.trim();
    const trimmedSector = dayWorkSector.trim();

    const isSameAsDefaultHours =
      trimmedEntry === selectedCell.defaultEntry &&
      trimmedBreak === selectedCell.defaultBreak &&
      trimmedExit === selectedCell.defaultExit;

    const isSameAsDefaultSector = trimmedSector === selectedCell.defaultSector;

    const customHours = {
      entryTime: isSameAsDefaultHours ? null : trimmedEntry || selectedCell.defaultEntry,
      breakTime: isSameAsDefaultHours ? null : trimmedBreak || selectedCell.defaultBreak,
      exitTime: isSameAsDefaultHours ? null : trimmedExit || selectedCell.defaultExit,
      workSector: isSameAsDefaultSector ? null : trimmedSector || null
    };

    setIsUpdating(true);
    try {
      await onUpdateShift(
        selectedCell.employeeId,
        selectedCell.date,
        'TRABALHO',
        cellNotes.trim() || null,
        undefined,
        customHours
      );
      setSelectedCell(null);
      setPendingStatus(null);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleApplyRangeStatus = async () => {
    if (!selectedCell || !pendingStatus) return;
    if (!rangeStartDate || !rangeEndDate) {
      setRangeError('Informe a data de início e a data de fim.');
      return;
    }
    if (rangeEndDate < rangeStartDate) {
      setRangeError('A data de fim não pode ser anterior à data de início.');
      return;
    }
    const daysCount = computeRangeDaysCount(rangeStartDate, rangeEndDate);
    if (daysCount > 366) {
      setRangeError('O período máximo permitido por lançamento é de 366 dias.');
      return;
    }

    setRangeError(null);
    setIsUpdating(true);
    try {
      await onUpdateShift(
        selectedCell.employeeId,
        rangeStartDate,
        pendingStatus,
        cellNotes.trim() || null,
        { startDate: rangeStartDate, endDate: rangeEndDate }
      );
      setSelectedCell(null);
      setPendingStatus(null);
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* CABEÇALHO DE IMPRESSÃO OFICIAL CLT (AFIXAÇÃO OBRIGATÓRIA EM LOJA) */}
      <div className="print-only hidden mb-4 text-black border-b-2 border-black pb-3">
        <div className="flex justify-between items-start">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="font-black text-xs uppercase px-2 py-0.5 bg-black text-white rounded">
                GRUPO SBF
              </span>
              <h2 className="text-base font-black uppercase tracking-wider text-black">
                QUADRO MENSAL DE ESCALA E REVEZAMENTO CLT (5X2)
              </h2>
            </div>
            <p className="text-[10px] text-gray-700 mt-0.5">
              {storeName ? `Unidade / Filial: ${storeName} (${storeCode || 'SBF'}) • ` : ''}
              {teamName ? `Time: ${teamName}${teamLeader ? ` (Liderança: ${teamLeader})` : ''} • ` : ''}
              Conformidade com os Artigos 67/71 e 74 § 2º da CLT • Portaria MTP 671 • DSR Obrigatório
            </p>
          </div>
          <div className="text-right text-[10px] text-gray-800">
            <p className="font-bold">Mês de Referência: {MONTH_NAMES_PT[month - 1]} / {year}</p>
            <p>Total de Colaboradores: {employees.length}</p>
            <p className="text-[9px] text-gray-500 mt-0.5">Horário de Funcionamento Conforme Escala</p>
          </div>
        </div>
      </div>

      {/* BANNER DE AUDITORIA OCULTADO PARA EVITAR NOTIFICAÇÕES DE ERRO NA ESCALA */}

      {/* LEGENDA RÁPIDA DE STATUS */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0D1117] p-4 rounded-xl border border-[#252B35] text-xs no-print">
        <div className="flex flex-wrap items-center gap-4">
          <span className="font-semibold text-[#9CA3AF] uppercase tracking-wider text-[11px]">
            Legenda CLT:
          </span>
          {Object.entries(SHIFT_LABELS).map(([statusKey, info]) => (
            <div key={statusKey} className="flex items-center gap-1.5">
              <span
                className={`w-6 h-6 flex items-center justify-center rounded-md text-xs font-mono font-semibold border ${info.bgClass} ${info.textClass}`}
              >
                {info.code}
              </span>
              <span className="text-[#9CA3AF] font-medium">{info.label}</span>
            </div>
          ))}
        </div>
        <div className="text-[#9CA3AF] text-xs font-normal">
          💡 Clique em qualquer turno na tabela para editar manualmente
        </div>
      </div>

      {/* TABELA DE ESCALA MENSAL */}
      <div className="schedule-table-container overflow-x-auto rounded-xl border border-[#252B35] bg-[#0D1117] shadow-xl">
        <table className="w-full text-center border-collapse">
          <thead>
            <tr className="bg-[#11161D] text-[#9CA3AF] text-xs border-b border-[#252B35]">
              <th className="sticky left-0 z-20 bg-[#11161D] px-4 py-3.5 text-left font-sans font-semibold min-w-[260px] max-w-[290px] shadow-[2px_0_10px_rgba(0,0,0,0.5)] text-[#F5F7FA] border-b border-[#252B35]">
                <div className="flex items-center justify-between">
                  <span className="font-heading font-semibold text-xs tracking-wide">Colaborador</span>
                  <span className="text-[10px] font-medium text-[#FFC400] bg-[#FFC400]/10 border border-[#FFC400]/30 px-2 py-0.5 rounded">
                    Jornada CLT
                  </span>
                </div>
                <div className="text-[10.5px] font-normal text-[#9CA3AF] mt-0.5">
                  Nome • Cargo • Horários {onReorderEmployees ? '• Arraste ou ↑↓' : '(Ent. • Int. • Saí.)'}
                </div>
              </th>
              {daysArray.map((day) => (
                <th
                  key={day.dayNum}
                  title={
                    day.closedHoliday
                      ? `${day.closedHoliday.name} — Loja Fechada`
                      : `${day.weekdayName}, dia ${day.dayNum}`
                  }
                  className={`px-1.5 py-2.5 min-w-[36px] border-l border-[#252B35]/60 transition-colors ${day.closedHoliday
                      ? 'bg-[#A855F7]/15 text-[#C084FC] font-bold border-l border-r border-[#A855F7]/35 th-holiday'
                      : day.isSun
                        ? 'bg-[#FFC400]/10 text-[#FFC400] font-semibold border-l border-r border-[#FFC400]/25 th-sunday'
                        : day.isSat
                          ? 'bg-[#141A22] text-[#F5F7FA] font-medium'
                          : 'font-medium text-[#9CA3AF]'
                    }`}
                >
                  <div className="text-[10px] uppercase tracking-wider font-sans">
                    {day.closedHoliday ? day.closedHoliday.shortLabel : day.weekdayName}
                  </div>
                  <div className="text-xs font-mono font-semibold mt-0.5">{day.dayNum}</div>
                </th>
              ))}
              <th className="px-3 py-3 bg-[#11161D] text-[#F5F7FA] font-heading font-semibold text-xs border-l border-[#252B35]">
                Trab.
              </th>
              <th className="px-3 py-3 bg-[#11161D] text-[#00C781] font-heading font-semibold text-xs border-l border-[#252B35]">
                Folgas
              </th>
              <th className="px-3 py-3 bg-[#11161D] text-[#FFC400] font-heading font-semibold text-xs border-l border-[#252B35]">
                Dom. Folga
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252B35]/60 text-xs">
            {employees.length === 0 ? (
              <tr>
                <td
                  colSpan={daysInMonth + 4}
                  className="py-14 text-center text-[#9CA3AF] italic bg-[#0D1117]"
                >
                  Nenhum colaborador encontrado na equipe da loja.
                </td>
              </tr>
            ) : (
              displayRows.map((row) => {
                if (row.type === 'header') {
                  const isManha = row.period === 'abertura';
                  return (
                    <tr
                      key={`group-hdr-${row.period}`}
                      className={
                        isManha
                          ? 'bg-[#FFC400]/10 border-t-2 border-[#FFC400]/35 print-group-manha'
                          : 'bg-[#38BDF8]/10 border-t-2 border-[#38BDF8]/35 print-group-fechamento'
                      }
                    >
                      <td
                        className={`sticky left-0 z-10 px-4 py-2 text-left font-heading font-bold text-xs shadow-[2px_0_10px_rgba(0,0,0,0.4)] ${
                          isManha
                            ? 'bg-[#1B180E] text-[#FFC400]'
                            : 'bg-[#0C1924] text-[#38BDF8]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 uppercase tracking-wider">
                          {isManha ? (
                            <Sun className="w-3.5 h-3.5 text-[#FFC400]" />
                          ) : (
                            <Moon className="w-3.5 h-3.5 text-[#38BDF8]" />
                          )}
                          {isManha ? 'Turno Manhã / Abertura' : 'Turno Fechamento'} ({row.count})
                        </span>
                      </td>
                      <td colSpan={daysInMonth + 3} className="px-3 py-2 text-left text-[10.5px] text-[#9CA3AF]">
                        Ordenado por lugar / setor na loja
                      </td>
                    </tr>
                  );
                }

                const emp = row.emp;
                const empIdx = row.idx;
                const visiblePos = visibleEmpIds.indexOf(emp.id);
                const prevVisibleId = visiblePos > 0 ? visibleEmpIds[visiblePos - 1] : null;
                const nextVisibleId =
                  visiblePos >= 0 && visiblePos < visibleEmpIds.length - 1
                    ? visibleEmpIds[visiblePos + 1]
                    : null;
                const isDragging = draggedEmpId === emp.id;
                const isDragOver = dragOverEmpId === emp.id && draggedEmpId !== emp.id;
                let totalWork = 0;
                let totalOff = 0;
                let sundayOff = 0;
                const rowBgClass = empIdx % 2 === 0 ? 'bg-[#0D1117]' : 'bg-[#10151D]';

                const empEntry = emp.entryTime || '08:00';
                const empBreak = emp.breakTime || '12:00 - 13:00';
                const empExit = emp.exitTime || '17:48';

                return (
                  <tr
                    key={emp.id}
                    onDragOver={(e) => {
                      if (!onReorderEmployees || !draggedEmpId || draggedEmpId === emp.id) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverEmpId !== emp.id) setDragOverEmpId(emp.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverEmpId === emp.id) setDragOverEmpId(null);
                    }}
                    onDrop={(e) => {
                      if (!onReorderEmployees) return;
                      e.preventDefault();
                      const srcId = draggedEmpId || e.dataTransfer.getData('text/plain');
                      if (srcId && srcId !== emp.id) {
                        onReorderEmployees(srcId, emp.id);
                      }
                      setDraggedEmpId(null);
                      setDragOverEmpId(null);
                    }}
                    className={`${rowBgClass} hover:bg-[#161D27] transition-colors duration-150 ${
                      isDragging ? 'opacity-45' : ''
                    } ${isDragOver ? 'border-t-2 border-t-[#FFC400]' : ''}`}
                  >
                    {/* NOME DO COLABORADOR COM CONTROLE DE ORDEM (ARRASTAR / ↑↓), EDIÇÃO RÁPIDA, BADGE 5x2 E HORÁRIOS */}
                    <td
                      draggable={Boolean(onReorderEmployees)}
                      onDragStart={(e) => {
                        if (!onReorderEmployees) return;
                        setDraggedEmpId(emp.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', emp.id);
                      }}
                      onDragEnd={() => {
                        setDraggedEmpId(null);
                        setDragOverEmpId(null);
                      }}
                      className={`sticky left-0 z-10 emp-col ${rowBgClass} px-3.5 py-3 text-left font-medium text-[#F5F7FA] shadow-[2px_0_10px_rgba(0,0,0,0.5)] border-b border-[#252B35]/60 group/emp min-w-[270px] max-w-[300px] ${
                        isDragOver ? 'ring-1 ring-inset ring-[#FFC400]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 truncate max-w-[185px]">
                          {onReorderEmployees && (
                            <span
                              className="cursor-grab active:cursor-grabbing text-[#9CA3AF]/50 hover:text-[#FFC400] transition shrink-0 no-print"
                              title="Arraste para mudar a sequência deste colaborador"
                            >
                              <GripVertical className="w-3.5 h-3.5" />
                            </span>
                          )}
                          <span className="font-semibold text-xs truncate text-[#F5F7FA]" title={emp.name}>
                            {emp.name}
                          </span>
                          <span
                            className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold uppercase tracking-wider bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/30 shrink-0"
                            title="Regime: Escala 5x2"
                          >
                            5x2
                          </span>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0 no-print">
                          {onReorderEmployees && (
                            <>
                              <button
                                type="button"
                                disabled={!prevVisibleId}
                                onClick={() => prevVisibleId && onReorderEmployees(emp.id, prevVisibleId)}
                                className="p-0.5 rounded text-[#9CA3AF]/60 hover:text-[#FFC400] hover:bg-[#161D27] transition disabled:opacity-20 disabled:cursor-not-allowed"
                                title={`Subir ${emp.name} na sequência`}
                              >
                                <ChevronUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={!nextVisibleId}
                                onClick={() => nextVisibleId && onReorderEmployees(emp.id, nextVisibleId)}
                                className="p-0.5 rounded text-[#9CA3AF]/60 hover:text-[#FFC400] hover:bg-[#161D27] transition disabled:opacity-20 disabled:cursor-not-allowed"
                                title={`Descer ${emp.name} na sequência`}
                              >
                                <ChevronDown className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {onEditEmployee && (
                            <button
                              type="button"
                              onClick={() => onEditEmployee(emp)}
                              className="opacity-50 group-hover/emp:opacity-100 hover:text-[#00C781] p-1 rounded hover:bg-[#161D27] transition text-[#9CA3AF]"
                              title={`Editar dados, cargo e horários de ${emp.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono text-[11px] text-[#E31B23] font-medium">{emp.matricula}</span>
                        {emp.role && (
                          <>
                            <span className="text-[#252B35]">•</span>
                            <span className="truncate max-w-[140px] text-[#9CA3AF] font-normal" title={emp.role}>
                              {emp.role}
                            </span>
                          </>
                        )}
                      </div>

                      {emp.workSector && (
                        <div
                          className="emp-sector-pill mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-[#38BDF8]/10 text-[#38BDF8] border border-[#38BDF8]/30 max-w-full"
                          title={`Local / Setor no dia trabalhado: ${emp.workSector}`}
                        >
                          <MapPin className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{emp.workSector}</span>
                        </div>
                      )}

                      {/* HORÁRIO DE ENTRADA, INTERVALO E SAÍDA TABULARES */}
                      <div className="emp-hours-box mt-1.5 flex items-center gap-1.5 text-[10.5px] text-[#E5E7EB] bg-[#11161D] px-2.5 py-1 rounded-md border border-[#252B35] font-mono shadow-inner">
                        <Clock className="w-3 h-3 text-[#FFC400] shrink-0" />
                        <span className="text-[#9CA3AF]" title="Horário de Entrada">
                          Ent: <strong className="text-[#F5F7FA] font-medium">{empEntry}</strong>
                        </span>
                        <span className="text-[#252B35]">•</span>
                        <span className="text-[#9CA3AF]" title="Intervalo Intrajornada de Repouso / Alimentação">
                          Int: <strong className="text-[#F5F7FA] font-medium">{empBreak}</strong>
                        </span>
                        <span className="text-[#252B35]">•</span>
                        <span className="text-[#9CA3AF]" title="Horário de Saída">
                          Saí: <strong className="text-[#F5F7FA] font-medium">{empExit}</strong>
                        </span>
                      </div>

                      {/* RESUMO DAS FOLGAS 5x2: 1 FIXA + 1 A ESCOLHER PELA EMPRESA */}
                      <div className="mt-1 flex items-center gap-1.5 text-[10px] text-[#9CA3AF]">
                        <span className="px-1.5 py-0.5 rounded bg-[#FFC400]/10 text-[#FFC400] border border-[#FFC400]/25 font-medium">
                          Fixa: {WEEKDAY_NAMES_PT[emp.preferredWeekdayOff ?? 0]}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#00C781]/10 text-[#00C781] border border-[#00C781]/25 font-medium">
                          2ª:{' '}
                          {emp.secondPreferredWeekdayOff !== null && emp.secondPreferredWeekdayOff !== undefined
                            ? `${WEEKDAY_NAMES_PT[emp.secondPreferredWeekdayOff]} (Empresa)`
                            : 'A escolher (Empresa)'}
                        </span>
                      </div>
                    </td>

                    {/* DIAS DO MÊS */}
                    {daysArray.map((day) => {
                      const shift = shiftMap.get(`${emp.id}_${day.dateStr}`);
                      const defaultStatus: ShiftStatus = day.closedHoliday
                        ? day.isSun
                          ? 'FOLGA_DOMINGO'
                          : 'FOLGA'
                        : 'TRABALHO';
                      const status = shift?.status || defaultStatus;
                      const badgeInfo = SHIFT_LABELS[status] || SHIFT_LABELS.TRABALHO;

                      if (status === 'TRABALHO') totalWork++;
                      if (status === 'FOLGA' || status === 'FOLGA_DOMINGO') totalOff++;
                      if (day.isSun && status === 'FOLGA_DOMINGO') sundayOff++;

                      const hasCustomDayHours =
                        status === 'TRABALHO' &&
                        Boolean(shift?.entryTime || shift?.breakTime || shift?.exitTime);
                      const hasCustomDaySector =
                        status === 'TRABALHO' && Boolean(shift?.workSector);
                      const effectiveEntry =
                        hasCustomDayHours && shift?.entryTime ? shift.entryTime : empEntry;
                      const effectiveBreak =
                        hasCustomDayHours && shift?.breakTime ? shift.breakTime : empBreak;
                      const effectiveExit =
                        hasCustomDayHours && shift?.exitTime ? shift.exitTime : empExit;
                      const effectiveSector =
                        hasCustomDaySector && shift?.workSector
                          ? shift.workSector
                          : emp.workSector || '';
                      const shiftHoursText = `${effectiveEntry} às ${effectiveExit} (Int: ${effectiveBreak})`;

                      return (
                        <td
                          key={day.dateStr}
                          className={`p-1 border-l border-[#252B35]/60 ${day.closedHoliday
                              ? 'bg-[#A855F7]/[0.07] border-l border-r border-[#A855F7]/25'
                              : day.isSun
                                ? 'bg-[#FFC400]/[0.02] border-l border-r border-[#FFC400]/15 td-sunday'
                                : ''
                            }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCell({
                                employeeId: emp.id,
                                date: day.dateStr,
                                currentStatus: status,
                                notes: shift?.notes,
                                employeeName: emp.name,
                                employeeHours: shiftHoursText,
                                employeeSector: effectiveSector || null,
                                defaultEntry: empEntry,
                                defaultBreak: empBreak,
                                defaultExit: empExit,
                                defaultSector: emp.workSector || ''
                              });
                              setCellNotes(shift?.notes || '');
                              setDayEntryTime(effectiveEntry);
                              setDayBreakTime(effectiveBreak);
                              setDayExitTime(effectiveExit);
                              setDayWorkSector(effectiveSector);
                              setPendingStatus(
                                status === 'TRABALHO' || isAbsenceStatus(status) ? status : null
                              );
                              setRangeStartDate(day.dateStr);
                              setRangeEndDate(day.dateStr);
                              setRangeError(null);
                            }}
                            title={`${emp.name} em ${day.dateStr}: ${badgeInfo.label}${
                              status === 'FOLGA' || status === 'FOLGA_DOMINGO'
                                ? day.closedHoliday
                                  ? ` (${day.closedHoliday.name})`
                                  : day.dayOfWeek === (emp.preferredWeekdayOff ?? 0)
                                  ? ' (Folga Fixa)'
                                  : ' (2ª Folga — Empresa)'
                                : ''
                            }${status === 'TRABALHO' ? ` • ${hasCustomDayHours ? 'Jornada alterada neste dia' : 'Horário'}: ${shiftHoursText}` : ''}${
                              status === 'TRABALHO' && effectiveSector
                                ? ` • ${hasCustomDaySector ? 'Setor alterado neste dia' : 'Setor'}: ${effectiveSector}`
                                : ''
                            }${shift?.notes ? ` • Obs: ${shift.notes}` : ''}`}
                            className={`w-7 h-7 mx-auto flex items-center justify-center rounded-md text-xs font-mono font-semibold border transition-all duration-150 hover:scale-105 active:scale-95 shadow-sm relative shift-badge shift-badge-${status} ${
                              hasCustomDayHours || hasCustomDaySector ? 'shift-badge-custom' : ''
                            } ${
                              hasCustomDayHours
                                ? 'bg-[#FFC400]/15 border-[#FFC400]/70 text-[#FFC400] hover:border-[#FFC400]'
                                : hasCustomDaySector
                                  ? 'bg-[#38BDF8]/15 border-[#38BDF8]/70 text-[#38BDF8] hover:border-[#38BDF8]'
                                  : `${badgeInfo.bgClass} ${badgeInfo.textClass}`
                            }`}
                          >
                            {badgeInfo.code}
                            {hasCustomDayHours && (
                              <span
                                className="absolute -top-1 -left-1 w-2 h-2 rounded-full bg-[#FFC400] border border-[#050608] no-print"
                                title={`Horário alterado neste dia: ${shiftHoursText}`}
                              />
                            )}
                            {hasCustomDaySector && (
                              <span
                                className="absolute -bottom-1 -left-1 w-2 h-2 rounded-full bg-[#38BDF8] border border-[#050608] no-print"
                                title={`Setor alterado neste dia: ${effectiveSector}`}
                              />
                            )}
                            {shift?.notes && !shift.notes.startsWith('Turno:') && !shift.notes.includes('Loja Fechada') && (
                              <span
                                className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#1683FF] border border-[#050608] no-print"
                                title={`Observação: ${shift.notes}`}
                              />
                            )}
                          </button>
                          {hasCustomDayHours && (
                            <div
                              className="print-day-hours text-[8.5px] font-mono font-semibold text-[#FFC400] leading-none mt-0.5 tracking-tighter"
                              title={`Jornada alterada: ${shiftHoursText}`}
                            >
                              {effectiveEntry}
                            </div>
                          )}
                          {hasCustomDaySector && (
                            <div
                              className="print-day-sector text-[8px] font-medium text-[#38BDF8] leading-none mt-0.5 truncate max-w-[34px] mx-auto"
                              title={`Setor neste dia: ${effectiveSector}`}
                            >
                              {shortSectorLabel(effectiveSector)}
                            </div>
                          )}
                        </td>
                      );
                    })}

                    {/* TOTAIS DO COLABORADOR */}
                    <td className="px-2.5 py-2 font-mono font-semibold text-xs text-[#F5F7FA] border-l border-[#252B35] bg-[#11161D]">
                      {totalWork}
                    </td>
                    <td className="px-2.5 py-2 font-mono font-semibold text-xs text-[#00C781] border-l border-[#252B35] bg-[#11161D]">
                      {totalOff}
                    </td>
                    <td className="px-2.5 py-2 font-mono font-semibold text-xs text-[#FFC400] border-l border-[#252B35] bg-[#11161D]">
                      {sundayOff}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>

          {/* LINHAS DE COBERTURA DIÁRIA (TOTAL, ABERTURA E FECHAMENTO) */}
          <tfoot>
            <tr className="print-foot-total bg-[#11161D] font-medium text-xs border-t-2 border-[#252B35] text-[#9CA3AF]">
              <td className="sticky left-0 z-20 bg-[#11161D] px-4 py-2.5 text-left font-heading font-semibold shadow-[2px_0_10px_rgba(0,0,0,0.5)] text-[#F5F7FA]">
                Em Trabalho
              </td>
              {dailyCoverage.map((cov, idx) => {
                const day = daysArray[idx];
                const isClosed = Boolean(day.closedHoliday);
                return (
                  <td
                    key={`cov-${idx}`}
                    title={
                      isClosed
                        ? `${day.closedHoliday!.name} — Loja Fechada`
                        : `${cov.total} colaborador(es) em trabalho (${cov.abertura} Abertura • ${cov.fechamento} Fechamento)`
                    }
                    className={`px-1 py-2 border-l border-[#252B35]/60 font-mono font-bold text-xs ${isClosed
                        ? 'bg-[#A855F7]/15 text-[#C084FC] text-[10px]'
                        : day.isSun
                          ? 'bg-[#FFC400]/10 text-[#FFC400]'
                          : 'text-[#F5F7FA]'
                      }`}
                  >
                    {isClosed && cov.total === 0 ? 'Fech.' : cov.total}
                  </td>
                );
              })}
              <td colSpan={3} className="border-l border-[#252B35] bg-[#11161D]"></td>
            </tr>

            {/* COBERTURA DIÁRIA — ABERTURA */}
            <tr className="print-foot-manha bg-[#0D1117] font-medium text-[11px] border-t border-[#252B35]/70 text-[#FFC400]">
              <td className="sticky left-0 z-20 bg-[#0D1117] px-4 py-2 text-left font-semibold shadow-[2px_0_10px_rgba(0,0,0,0.5)] text-[#FFC400]">
                <span className="inline-flex items-center gap-1.5">
                  <Sun className="w-3.5 h-3.5 text-[#FFC400]" />
                  Abertura
                </span>
              </td>
              {dailyCoverage.map((cov, idx) => {
                const day = daysArray[idx];
                const isClosed = Boolean(day.closedHoliday);
                return (
                  <td
                    key={`cov-ab-${idx}`}
                    title={
                      isClosed
                        ? `${day.closedHoliday!.name} — Loja Fechada`
                        : `${cov.abertura} colaborador(es) na Abertura`
                    }
                    className={`px-1 py-1.5 border-l border-[#252B35]/60 font-mono font-semibold ${isClosed
                        ? 'bg-[#A855F7]/10 text-[#C084FC]/70'
                        : 'text-[#FFC400]'
                      }`}
                  >
                    {isClosed && cov.abertura === 0 ? '—' : cov.abertura}
                  </td>
                );
              })}
              <td colSpan={3} className="border-l border-[#252B35] bg-[#0D1117]"></td>
            </tr>

            {/* COBERTURA DIÁRIA — FECHAMENTO */}
            <tr className="print-foot-fechamento bg-[#0D1117] font-medium text-[11px] border-t border-[#252B35]/70 text-[#38BDF8]">
              <td className="sticky left-0 z-20 bg-[#0D1117] px-4 py-2 text-left font-semibold shadow-[2px_0_10px_rgba(0,0,0,0.5)] text-[#38BDF8]">
                <span className="inline-flex items-center gap-1.5">
                  <Moon className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Fechamento
                </span>
              </td>
              {dailyCoverage.map((cov, idx) => {
                const day = daysArray[idx];
                const isClosed = Boolean(day.closedHoliday);
                return (
                  <td
                    key={`cov-fech-${idx}`}
                    title={
                      isClosed
                        ? `${day.closedHoliday!.name} — Loja Fechada`
                        : `${cov.fechamento} colaborador(es) no Fechamento`
                    }
                    className={`px-1 py-1.5 border-l border-[#252B35]/60 font-mono font-semibold ${isClosed
                        ? 'bg-[#A855F7]/10 text-[#C084FC]/70'
                        : 'text-[#38BDF8]'
                      }`}
                  >
                    {isClosed && cov.fechamento === 0 ? '—' : cov.fechamento}
                  </td>
                );
              })}
              <td colSpan={3} className="border-l border-[#252B35] bg-[#0D1117]"></td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* RODAPÉ DE IMPRESSÃO - LEGENDA CLT, ASSINATURAS E FISCALIZAÇÃO */}
      <div className="print-only hidden mt-6 pt-3 border-t-2 border-black text-black">
        {/* LEGENDA COMPACTA DE IMPRESSÃO */}
        <div className="flex items-center justify-between gap-4 pb-3 mb-4 border-b border-gray-300 text-[9.5px]">
          <span className="font-bold uppercase tracking-wider text-black">LEGENDA CLT:</span>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <strong className="border-2 border-gray-700 text-black px-1.5 py-0.2 rounded bg-white">T</strong> Trabalho Regular
            </span>
            <span className="flex items-center gap-1">
              <strong className="border-2 border-red-700 text-red-900 px-1.5 py-0.2 rounded bg-red-200">F</strong> Folga Semanal (FSR)
            </span>
            <span className="flex items-center gap-1">
              <strong className="border-2 border-amber-700 text-amber-900 px-1.5 py-0.2 rounded bg-amber-300">FD</strong> Folga em Domingo (DSR)
            </span>
            <span className="flex items-center gap-1">
              <strong className="border-2 border-sky-700 text-sky-900 px-1.5 py-0.2 rounded bg-sky-200">FE</strong> Férias
            </span>
            <span className="flex items-center gap-1">
              <strong className="border-2 border-purple-700 text-purple-900 px-1.5 py-0.2 rounded bg-purple-200">A</strong> Atestado Médico
            </span>
            <span className="flex items-center gap-1">
              <strong className="border-2 border-fuchsia-700 text-fuchsia-900 px-1.5 py-0.2 rounded bg-fuchsia-200">AF</strong> Afastamento
            </span>
          </div>
          <span className="text-gray-600 italic">Afixação Obrigatória (Art. 74 § 2º CLT)</span>
        </div>

        {/* BLOCO DE ASSINATURAS */}
        <div className="grid grid-cols-2 gap-16 text-center text-xs pt-1">
          <div className="border-t border-black pt-2">
            <p className="font-bold text-xs uppercase">
              {teamName ? `Liderança do Time — ${teamName}` : 'Gerência / Liderança da Loja'}
            </p>
            <p className="text-[10px] text-gray-600">
              {teamLeader ? `${teamLeader} • Assinatura e Carimbo` : 'Assinatura do Responsável e Carimbo'}
            </p>
          </div>
          <div className="border-t border-black pt-2">
            <p className="font-bold text-xs uppercase">Fiscalização Trabalhista / Equipe</p>
            <p className="text-[10px] text-gray-600">Ciente da Equipe • Afixado no Mural Oficial da Loja</p>
          </div>
        </div>
      </div>

      {/* MODAL DE EDIÇÃO DE TURNO - SAAS CORPORATIVO */}
      {selectedCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl p-6 max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl space-y-5">
            <div>
              <h4 className="text-base font-heading font-bold text-[#F5F7FA]">
                Alterar Turno de Trabalho
              </h4>
              <div className="text-xs text-[#9CA3AF] mt-2 space-y-1.5">
                <div>
                  Colaborador: <strong className="text-[#F5F7FA] font-medium">{selectedCell.employeeName}</strong>
                </div>
                <div>
                  Data:{' '}
                  <strong className="text-[#F5F7FA] font-medium font-mono">
                    {format(parseISO(selectedCell.date), "dd 'de' MMMM 'de' yyyy", { locale: ptBR })}
                  </strong>
                </div>
                {selectedCell.employeeSector && (
                  <div className="text-[11px] text-[#38BDF8] bg-[#38BDF8]/10 px-2.5 py-1.5 rounded-lg border border-[#38BDF8]/30 flex items-center gap-1.5 mt-1">
                    <MapPin className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                    <span>Setor na Loja: <strong className="text-[#F5F7FA]">{selectedCell.employeeSector}</strong></span>
                  </div>
                )}
                {selectedCell.employeeHours && (
                  <div className="text-[11px] text-[#9CA3AF] font-mono bg-[#11161D] p-2 rounded-lg border border-[#252B35] flex items-center gap-1.5 mt-1">
                    <Clock className="w-3.5 h-3.5 text-[#FFC400] shrink-0" />
                    <span>Jornada: <strong className="text-[#F5F7FA]">{selectedCell.employeeHours}</strong></span>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              {Object.entries(SHIFT_LABELS).map(([statusKey, info]) => {
                const typedKey = statusKey as ShiftStatus;
                const isAbsence = isAbsenceStatus(typedKey);
                const isSelected = pendingStatus
                  ? pendingStatus === typedKey
                  : selectedCell.currentStatus === typedKey;
                return (
                  <button
                    key={statusKey}
                    type="button"
                    disabled={isUpdating}
                    onClick={() => handleStatusChange(typedKey)}
                    className={`w-full flex items-center justify-between p-3 rounded-xl border text-sm font-medium transition duration-150 ${isSelected
                        ? 'border-[#E31B23] bg-[#E31B23]/15 text-[#F5F7FA]'
                        : 'border-[#252B35] hover:border-[#252B35]/80 bg-[#11161D] hover:bg-[#161D27] text-[#9CA3AF] hover:text-[#F5F7FA]'
                      }`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-7 h-7 flex items-center justify-center rounded-md text-xs font-mono font-semibold border ${info.bgClass} ${info.textClass}`}
                      >
                        {info.code}
                      </span>
                      <div className="text-left">
                        <span className="font-sans font-medium text-xs block">{info.label}</span>
                        {typedKey === 'TRABALHO' && (
                          <span className="text-[10px] text-[#FFC400]/90">
                            Permite alterar horários e setor na loja deste dia
                          </span>
                        )}
                        {isAbsence && (
                          <span className="text-[10px] text-[#9CA3AF]">
                            Permite definir data de início e fim
                          </span>
                        )}
                      </div>
                    </div>
                    {isSelected && <CheckCircle2 className="w-4 h-4 text-[#E31B23]" />}
                  </button>
                );
              })}
            </div>

            {/* JORNADA INDIVIDUAL DE TRABALHO DESTE DIA (ENTRADA, INTERVALO E SAÍDA) */}
            {pendingStatus === 'TRABALHO' && (
              <div className="p-3.5 rounded-xl bg-[#11161D] border border-[#FFC400]/35 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5F7FA]">
                    <Clock className="w-4 h-4 text-[#FFC400]" />
                    <span>Jornada de Trabalho deste Dia</span>
                  </div>
                  {(dayEntryTime.trim() !== selectedCell.defaultEntry ||
                    dayBreakTime.trim() !== selectedCell.defaultBreak ||
                    dayExitTime.trim() !== selectedCell.defaultExit) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDayEntryTime(selectedCell.defaultEntry);
                        setDayBreakTime(selectedCell.defaultBreak);
                        setDayExitTime(selectedCell.defaultExit);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[#FFC400]/15 text-[#FFC400] hover:bg-[#FFC400]/25 border border-[#FFC400]/35 transition"
                      title="Voltar ao horário padrão do colaborador"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restaurar padrão
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-[#00C781] block">
                      Entrada
                    </label>
                    <input
                      type="text"
                      placeholder="09:50"
                      value={dayEntryTime}
                      onChange={(e) => setDayEntryTime(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono bg-[#050608] text-[#F5F7FA] border border-[#252B35] hover:border-[#00C781]/50 rounded-lg focus:outline-none focus:border-[#00C781] transition"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-[#FFC400] block">
                      Intervalo
                    </label>
                    <input
                      type="text"
                      placeholder="14:00 - 15:00"
                      value={dayBreakTime}
                      onChange={(e) => setDayBreakTime(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono bg-[#050608] text-[#F5F7FA] border border-[#252B35] hover:border-[#FFC400]/50 rounded-lg focus:outline-none focus:border-[#FFC400] transition"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-[#38BDF8] block">
                      Saída
                    </label>
                    <input
                      type="text"
                      placeholder="19:05"
                      value={dayExitTime}
                      onChange={(e) => setDayExitTime(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono bg-[#050608] text-[#F5F7FA] border border-[#252B35] hover:border-[#38BDF8]/50 rounded-lg focus:outline-none focus:border-[#38BDF8] transition"
                    />
                  </div>
                </div>

                {/* Atalhos rápidos de jornada para este dia */}
                <div className="space-y-1.5">
                  <span className="text-[10px] font-medium text-[#9CA3AF] block">
                    Atalhos rápidos para este dia:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {DAILY_HOURS_PRESETS.map((preset) => {
                      const isActive =
                        dayEntryTime.trim() === preset.entry &&
                        dayExitTime.trim() === preset.exit;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setDayEntryTime(preset.entry);
                            setDayBreakTime(preset.breakT);
                            setDayExitTime(preset.exit);
                          }}
                          className={`px-2 py-1 rounded-md text-[10.5px] font-mono border transition ${
                            isActive
                              ? 'bg-[#FFC400]/20 border-[#FFC400] text-[#FFC400] font-semibold'
                              : 'bg-[#0D1117] border-[#252B35] text-[#9CA3AF] hover:text-[#F5F7FA] hover:border-[#FFC400]/40'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <p className="text-[10.5px] text-[#9CA3AF]/80">
                  Esta alteração muda o horário <strong className="text-[#F5F7FA]">somente neste dia</strong>, mantendo o horário padrão do colaborador ({selectedCell.defaultEntry} às {selectedCell.defaultExit}) nos demais dias.
                </p>

                {/* LUGAR / SETOR NA LOJA NESTE DIA */}
                <div className="pt-3 border-t border-[#252B35] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5F7FA]">
                      <MapPin className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Lugar / Setor na Loja neste Dia</span>
                    </div>
                    {dayWorkSector.trim() !== selectedCell.defaultSector && (
                      <button
                        type="button"
                        onClick={() => setDayWorkSector(selectedCell.defaultSector)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-[#38BDF8]/15 text-[#38BDF8] hover:bg-[#38BDF8]/25 border border-[#38BDF8]/35 transition"
                        title="Voltar ao setor padrão do colaborador"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        Padrão
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    placeholder="Selecione abaixo ou digite o setor deste dia..."
                    value={dayWorkSector}
                    onChange={(e) => setDayWorkSector(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#050608] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#38BDF8]/50 rounded-lg focus:outline-none focus:border-[#38BDF8] transition"
                  />

                  <div className="flex flex-wrap gap-1.5">
                    {STORE_WORK_SECTORS.map((sector) => {
                      const isPicked = dayWorkSector.trim() === sector;
                      return (
                        <button
                          key={sector}
                          type="button"
                          onClick={() => setDayWorkSector(isPicked ? '' : sector)}
                          className={`px-2 py-1 rounded-md text-[10.5px] border transition ${
                            isPicked
                              ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-[#38BDF8] font-semibold'
                              : 'bg-[#0D1117] border-[#252B35] text-[#9CA3AF] hover:text-[#F5F7FA] hover:border-[#38BDF8]/40'
                          }`}
                        >
                          {sector}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* PERÍODO (DATA DE INÍCIO E FIM) PARA FÉRIAS, ATESTADO E AFASTAMENTO */}
            {pendingStatus && isAbsenceStatus(pendingStatus) && (
              <div className="p-3.5 rounded-xl bg-[#11161D] border border-[#A855F7]/35 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5F7FA]">
                    <CalendarRange className="w-4 h-4 text-[#C084FC]" />
                    <span>Período de {SHIFT_LABELS[pendingStatus].label}</span>
                  </div>
                  {computeRangeDaysCount(rangeStartDate, rangeEndDate) > 0 && (
                    <span className="px-2 py-0.5 rounded-md text-[10.5px] font-mono font-semibold bg-[#A855F7]/15 text-[#C084FC] border border-[#A855F7]/35">
                      {computeRangeDaysCount(rangeStartDate, rangeEndDate)}{' '}
                      {computeRangeDaysCount(rangeStartDate, rangeEndDate) === 1 ? 'dia' : 'dias'}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-[#9CA3AF] block">
                      Data de Início
                    </label>
                    <input
                      type="date"
                      value={rangeStartDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRangeStartDate(val);
                        if (val && (!rangeEndDate || rangeEndDate < val)) {
                          setRangeEndDate(val);
                        }
                        setRangeError(null);
                      }}
                      className="w-full px-2.5 py-2 text-xs font-mono bg-[#050608] text-[#F5F7FA] border border-[#252B35] hover:border-[#3E4756] rounded-lg focus:outline-none focus:border-[#A855F7] transition"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-[#9CA3AF] block">
                      Data de Fim
                    </label>
                    <input
                      type="date"
                      min={rangeStartDate || undefined}
                      value={rangeEndDate}
                      onChange={(e) => {
                        setRangeEndDate(e.target.value);
                        setRangeError(null);
                      }}
                      className="w-full px-2.5 py-2 text-xs font-mono bg-[#050608] text-[#F5F7FA] border border-[#252B35] hover:border-[#3E4756] rounded-lg focus:outline-none focus:border-[#A855F7] transition"
                    />
                  </div>
                </div>

                {rangeError && (
                  <p className="text-[11px] text-[#FF5252] font-medium">{rangeError}</p>
                )}

                <p className="text-[10.5px] text-[#9CA3AF]/80">
                  Todos os dias entre o início e o fim serão marcados automaticamente como{' '}
                  <strong className="text-[#F5F7FA]">{SHIFT_LABELS[pendingStatus].label} ({SHIFT_LABELS[pendingStatus].code})</strong>.
                </p>
              </div>
            )}

            {/* CAMPO DE OBSERVAÇÃO / JUSTIFICATIVA */}
            <div className="space-y-1.5 pt-1">
              <label className="text-[11px] font-medium text-[#9CA3AF]">
                Observação / Justificativa (Opcional):
              </label>
              <input
                type="text"
                placeholder="Ex: Atestado Dr. Silva, Férias regulamentares, INSS..."
                value={cellNotes}
                onChange={(e) => setCellNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition"
              />
              <p className="text-[10.5px] text-[#9CA3AF]/70">
                {pendingStatus === 'TRABALHO'
                  ? 'Ajuste a jornada do dia acima (se necessário) e clique em "Salvar Turno e Jornada".'
                  : pendingStatus && isAbsenceStatus(pendingStatus)
                    ? 'Defina as datas acima e clique em "Aplicar" para salvar o período.'
                    : 'Clique em Folga ou Folga Domingo para aplicar no dia, em Trabalho para ajustar a jornada deste dia, ou em Férias / Atestado / Afastamento para definir período.'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => {
                  setSelectedCell(null);
                  setPendingStatus(null);
                  setRangeError(null);
                }}
                className="px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA] hover:bg-[#11161D] rounded-lg transition"
              >
                Cancelar
              </button>
              {pendingStatus === 'TRABALHO' && (
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={handleSaveWorkDayShift}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#E31B23] hover:bg-[#B91C1C] rounded-lg transition shadow-sm disabled:opacity-50"
                >
                  {isUpdating ? 'Salvando...' : 'Salvar Turno e Jornada'}
                </button>
              )}
              {pendingStatus && isAbsenceStatus(pendingStatus) && (
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={handleApplyRangeStatus}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#E31B23] hover:bg-[#B91C1C] rounded-lg transition shadow-sm disabled:opacity-50"
                >
                  {isUpdating
                    ? 'Aplicando...'
                    : `Aplicar ${SHIFT_LABELS[pendingStatus].label}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
