'use client';

import React, { useState } from 'react';
import {
  EmployeeInfo,
  ShiftEntry,
  ShiftStatus,
  CLTComplianceReport,
  SHIFT_LABELS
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
  Sparkles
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
  onUpdateShift: (employeeId: string, date: string, newStatus: ShiftStatus, notes?: string | null) => Promise<void>;
  onRegenerateSchedule?: () => Promise<void>;
  onEditEmployee?: (employee: EmployeeInfo) => void;
}

const WEEKDAY_NAMES_PT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTH_NAMES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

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
  onUpdateShift,
  onRegenerateSchedule,
  onEditEmployee
}: ScheduleGridProps) {
  const [selectedCell, setSelectedCell] = useState<{
    employeeId: string;
    date: string;
    currentStatus: ShiftStatus;
    notes?: string | null;
    employeeName: string;
    employeeHours?: string;
  } | null>(null);
  const [cellNotes, setCellNotes] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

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

  const dailyCoverage = daysArray.map((day) => {
    let workingCount = 0;
    for (const emp of employees) {
      const shift = shiftMap.get(`${emp.id}_${day.dateStr}`);
      if (shift && shift.status === 'TRABALHO') {
        workingCount++;
      }
    }
    return workingCount;
  });

  const handleStatusChange = async (newStatus: ShiftStatus) => {
    if (!selectedCell) return;
    setIsUpdating(true);
    try {
      await onUpdateShift(
        selectedCell.employeeId,
        selectedCell.date,
        newStatus,
        cellNotes.trim() || null
      );
      setSelectedCell(null);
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

      {/* BANNER DE AUDITORIA CLT EM TEMPO REAL - PADRÃO SAAS CORPORATIVO */}
      {complianceReport && (
        <div
          className={`rounded-2xl border p-5 transition-all no-print ${complianceReport.isCompliant
              ? 'bg-[#0D1117] border-[#00C781]/30 shadow-sm'
              : 'bg-[#0D1117] border-[#E31B23]/40 shadow-sm'
            }`}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div
                className={`p-2.5 rounded-xl border ${complianceReport.isCompliant
                    ? 'bg-[#00C781]/10 border-[#00C781]/30 text-[#00C781]'
                    : 'bg-[#E31B23]/10 border-[#E31B23]/30 text-[#E31B23]'
                  }`}
              >
                {complianceReport.isCompliant ? (
                  <ShieldCheck className="w-6 h-6" />
                ) : (
                  <AlertTriangle className="w-6 h-6" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                    {complianceReport.isCompliant
                      ? 'Escala 100% em Conformidade com a CLT'
                      : 'Atenção: Risco Trabalhista Detectado na Escala'}
                  </h3>
                  <span
                    className={`text-xs px-2.5 py-0.5 rounded-full font-heading font-bold uppercase tracking-wider border ${complianceReport.isCompliant
                        ? 'bg-[#00C781]/15 text-[#00C781] border-[#00C781]/30'
                        : 'bg-[#E31B23]/15 text-[#E31B23] border-[#E31B23]/30'
                      }`}
                  >
                    Score: {complianceReport.summary.score}%
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#9CA3AF] mt-0.5 font-normal leading-relaxed">
                  {complianceReport.isCompliant
                    ? 'Nenhum colaborador ultrapassa 5 dias contínuos, todos cumprem 2 folgas semanais (5x2) e a loja abre todos os dias (exceto Natal e Ano Novo).'
                    : `${complianceReport.summary.totalViolations} infração(ões) às normas da escala 5x2 / abertura diária identificada(s).`}
                </p>
              </div>
            </div>

            {!complianceReport.isCompliant && onRegenerateSchedule && (
              <button
                type="button"
                onClick={onRegenerateSchedule}
                disabled={isGenerating}
                className="flex items-center gap-2 px-4 py-2.5 bg-[#E31B23] hover:bg-[#B91C1C] text-white text-xs font-semibold rounded-xl transition shadow-sm hover:shadow-md tracking-wide disabled:opacity-50 active:scale-98"
              >
                <Sparkles className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
                {isGenerating ? 'Corrigindo Escala...' : 'Corrigir Automaticamente (Regenerar 5x2)'}
              </button>
            )}
          </div>

          {/* Detalhes das infrações se houver */}
          {!complianceReport.isCompliant && (
            <div className="mt-4 pt-4 border-t border-[#252B35] space-y-2">
              {complianceReport.continuousWorkViolations.map((v, i) => (
                <div
                  key={`cont-${i}`}
                  className="flex items-start gap-2 text-xs text-[#FF5252] bg-[#160A0C] p-2.5 rounded-xl border border-[#E31B23]/30"
                >
                  <XCircle className="w-4 h-4 mt-0.5 flex-shrink-0 text-[#E31B23]" />
                  <div>
                    <span className="font-semibold text-[#F5F7FA]">{v.employeeName}: </span>
                    {v.message}
                  </div>
                </div>
              ))}

              {complianceReport.sundayViolations.map((v, i) => (
                <div
                  key={`sun-${i}`}
                  className="flex items-start gap-2 text-xs text-[#FFE082] bg-[#1C1607] p-2.5 rounded-xl border border-[#FFC400]/30"
                >
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0 text-[#FFC400]" />
                  <div>
                    <span className="font-semibold text-[#F5F7FA]">{v.employeeName}: </span>
                    {v.message}
                  </div>
                </div>
              ))}

              {(complianceReport.fiveTwoViolations || []).map((v, i) => (
                <div
                  key={`ft-${i}`}
                  className="flex items-start gap-2 text-xs text-[#FF5252] bg-[#160A0C] p-2.5 rounded-xl border border-[#E31B23]/30"
                >
                  <XCircle className="w-4 h-4 mt-0.5 flex-shrink-0 text-[#E31B23]" />
                  <div>
                    <span className="font-semibold text-[#F5F7FA]">{v.employeeName}: </span>
                    {v.message}
                  </div>
                </div>
              ))}

              {(complianceReport.storeCoverageViolations || []).map((v, i) => (
                <div
                  key={`cov-${i}`}
                  className="flex items-start gap-2 text-xs text-[#FF5252] bg-[#160A0C] p-2.5 rounded-xl border border-[#E31B23]/30"
                >
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0 text-[#E31B23]" />
                  <div>
                    <span className="font-semibold text-[#F5F7FA]">
                      {v.type === 'WORK_ON_CLOSED_HOLIDAY' ? 'Feriado Fechado: ' : 'Cobertura de Loja: '}
                    </span>
                    {v.message}
                  </div>
                </div>
              ))}

              {complianceReport.compensatoryOffViolations.map((v, i) => (
                <div
                  key={`comp-${i}`}
                  className="flex items-start gap-2 text-xs text-[#FFE082] bg-[#1C1607] p-2.5 rounded-xl border border-[#FFC400]/30"
                >
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0 text-[#FFC400]" />
                  <div>
                    <span className="font-semibold text-[#F5F7FA]">{v.employeeName}: </span>
                    {v.message}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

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
                  Nome • Cargo • Horários (Ent. • Int. • Saí.)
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
                      ? 'bg-[#A855F7]/15 text-[#C084FC] font-bold border-l border-r border-[#A855F7]/35'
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
              employees.map((emp, empIdx) => {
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
                    className={`${rowBgClass} hover:bg-[#161D27] transition-colors duration-150`}
                  >
                    {/* NOME DO COLABORADOR COM BOTÃO DE EDIÇÃO RÁPIDA, BADGE 5x2 E HORÁRIOS */}
                    <td className={`sticky left-0 z-10 emp-col ${rowBgClass} px-3.5 py-3 text-left font-medium text-[#F5F7FA] shadow-[2px_0_10px_rgba(0,0,0,0.5)] border-b border-[#252B35]/60 group/emp min-w-[260px] max-w-[290px]`}>
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 truncate max-w-[195px]">
                          <span className="font-semibold text-xs truncate text-[#F5F7FA]" title={emp.name}>
                            {emp.name}
                          </span>
                          <span
                            className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold uppercase tracking-wider bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/30"
                            title="Regime: Escala 5x2"
                          >
                            5x2
                          </span>
                        </div>
                        {onEditEmployee && (
                          <button
                            type="button"
                            onClick={() => onEditEmployee(emp)}
                            className="opacity-40 group-hover/emp:opacity-100 hover:text-[#00C781] p-1 rounded hover:bg-[#161D27] transition text-[#9CA3AF]"
                            title={`Editar dados, cargo e horários de ${emp.name}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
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

                      const shiftHoursText = `${empEntry} às ${empExit} (Int: ${empBreak})`;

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
                                employeeHours: shiftHoursText
                              });
                              setCellNotes(shift?.notes || '');
                            }}
                            title={`${emp.name} em ${day.dateStr}: ${badgeInfo.label}${
                              status === 'FOLGA' || status === 'FOLGA_DOMINGO'
                                ? day.closedHoliday
                                  ? ` (${day.closedHoliday.name})`
                                  : day.dayOfWeek === (emp.preferredWeekdayOff ?? 0)
                                  ? ' (Folga Fixa)'
                                  : ' (2ª Folga — Empresa)'
                                : ''
                            }${status === 'TRABALHO' ? ` • Horário: ${shiftHoursText}` : ''}${shift?.notes ? ` • Obs: ${shift.notes}` : ''}`}
                            className={`w-7 h-7 mx-auto flex items-center justify-center rounded-md text-xs font-mono font-semibold border transition-all duration-150 hover:scale-105 active:scale-95 shadow-sm relative shift-badge shift-badge-${status} ${badgeInfo.bgClass} ${badgeInfo.textClass}`}
                          >
                            {badgeInfo.code}
                            {shift?.notes && !shift.notes.startsWith('Turno:') && !shift.notes.includes('Loja Fechada') && (
                              <span
                                className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#1683FF] border border-[#050608]"
                                title={`Observação: ${shift.notes}`}
                              />
                            )}
                          </button>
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

          {/* LINHA DE COBERTURA DIÁRIA */}
          <tfoot>
            <tr className="bg-[#11161D] font-medium text-xs border-t-2 border-[#252B35] text-[#9CA3AF]">
              <td className="sticky left-0 z-20 bg-[#11161D] px-4 py-2.5 text-left font-heading font-semibold shadow-[2px_0_10px_rgba(0,0,0,0.5)] text-[#F5F7FA]">
                Em Trabalho
              </td>
              {dailyCoverage.map((count, idx) => {
                const day = daysArray[idx];
                const isClosed = Boolean(day.closedHoliday);
                const isZeroOpenDay = !isClosed && count === 0 && employees.length > 0;
                const isWorkingOnClosed = isClosed && count > 0;
                return (
                  <td
                    key={`cov-${idx}`}
                    title={
                      isClosed
                        ? `${day.closedHoliday!.name} — Loja Fechada`
                        : isZeroOpenDay
                          ? 'Atenção: loja sem cobertura neste dia'
                          : `${count} colaborador(es) em trabalho`
                    }
                    className={`px-1 py-2 border-l border-[#252B35]/60 font-mono font-bold text-xs ${isZeroOpenDay || isWorkingOnClosed
                        ? 'bg-[#E31B23]/20 text-[#E31B23]'
                        : isClosed
                          ? 'bg-[#A855F7]/15 text-[#C084FC] text-[10px]'
                          : day.isSun
                            ? 'bg-[#FFC400]/10 text-[#FFC400]'
                            : 'text-[#F5F7FA]'
                      }`}
                  >
                    {isClosed && count === 0 ? 'Fech.' : count}
                  </td>
                );
              })}
              <td colSpan={3} className="border-l border-[#252B35] bg-[#11161D]"></td>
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
              <strong className="border border-gray-400 px-1 py-0.2 rounded bg-gray-50">T</strong> Trabalho Regular
            </span>
            <span className="flex items-center gap-1">
              <strong className="border border-red-400 text-red-700 px-1 py-0.2 rounded bg-red-50">F</strong> Folga Semanal (FSR)
            </span>
            <span className="flex items-center gap-1">
              <strong className="border border-amber-400 text-amber-800 px-1 py-0.2 rounded bg-amber-50">FD</strong> Folga em Domingo (DSR)
            </span>
            <span className="flex items-center gap-1">
              <strong className="border border-blue-400 text-blue-800 px-1 py-0.2 rounded bg-blue-50">FE</strong> Férias
            </span>
            <span className="flex items-center gap-1">
              <strong className="border border-purple-400 text-purple-800 px-1 py-0.2 rounded bg-purple-50">A</strong> Atestado Médico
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
          <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl p-6 max-w-sm w-full shadow-2xl space-y-5">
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
                const isCurrent = selectedCell.currentStatus === statusKey;
                return (
                  <button
                    key={statusKey}
                    disabled={isUpdating}
                    onClick={() => handleStatusChange(statusKey as ShiftStatus)}
                    className={`w-full flex items-center justify-between p-3 rounded-xl border text-sm font-medium transition duration-150 ${isCurrent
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
                      <span className="font-sans font-medium text-xs">{info.label}</span>
                    </div>
                    {isCurrent && <CheckCircle2 className="w-4 h-4 text-[#E31B23]" />}
                  </button>
                );
              })}
            </div>

            {/* CAMPO DE OBSERVAÇÃO / JUSTIFICATIVA */}
            <div className="space-y-1.5 pt-1">
              <label className="text-[11px] font-medium text-[#9CA3AF]">
                Observação / Justificativa (Opcional):
              </label>
              <input
                type="text"
                placeholder="Ex: Atestado Dr. Silva, Férias regulamentares..."
                value={cellNotes}
                onChange={(e) => setCellNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition"
              />
              <p className="text-[10.5px] text-[#9CA3AF]/70">
                Selecione um dos botões acima para aplicar a alteração com esta observação.
              </p>
            </div>

            <div className="flex items-center justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                className="px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA] hover:bg-[#11161D] rounded-lg transition"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
