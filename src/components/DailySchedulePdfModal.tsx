'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  DepartmentInfo,
  EmployeeInfo,
  SHIFT_LABELS,
  STORE_WORK_SECTORS,
  ShiftEntry,
  ShiftStatus,
  classifyShiftPeriodForDay
} from '@/lib/types';
import { getStoreClosedHoliday } from '@/lib/holidays';
import { authFetch } from '@/lib/apiClient';
import {
  mergeEmployeesWithLocalOverrides,
  mergeShiftsWithLocalOverrides
} from '@/lib/localShiftStore';
import {
  X,
  Printer,
  FileDown,
  Calendar,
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
  Square
} from 'lucide-react';
import { format, getDaysInMonth, parseISO } from 'date-fns';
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
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [selectedDeptId, setSelectedDeptId] = useState<string>(initialDepartmentId);
  const [selectedWorkSector, setSelectedWorkSector] = useState<string>('');
  const [groupMode, setGroupMode] = useState<GroupMode>('period');
  const [includeOffList, setIncludeOffList] = useState<boolean>(true);
  const [includeSignCol, setIncludeSignCol] = useState<boolean>(false);

  const [storeEmployees, setStoreEmployees] = useState<EmployeeInfo[]>(initialEmployees);
  const [storeShifts, setStoreShifts] = useState<ShiftEntry[]>(initialShifts);
  const [isLoadingStoreData, setIsLoadingStoreData] = useState<boolean>(false);

  const daysInMonth = useMemo(() => getDaysInMonth(new Date(year, month - 1, 1)), [year, month]);

  // Sincronizar filtros iniciais ao abrir o modal
  useEffect(() => {
    if (!isOpen) return;
    const today = new Date();
    if (today.getFullYear() === year && today.getMonth() + 1 === month) {
      setSelectedDay(today.getDate());
    } else {
      setSelectedDay(1);
    }
    setSelectedDeptId(initialDepartmentId || '');
    setSelectedWorkSector('');
    setStoreEmployees(initialEmployees);
    setStoreShifts(initialShifts);
  }, [isOpen, year, month, initialDepartmentId, initialEmployees, initialShifts]);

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
        console.error('Erro ao carregar dados completos do dia para PDF:', err);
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
  const closedHoliday = useMemo(() => getStoreClosedHoliday(selectedDateStr), [selectedDateStr]);

  const formattedDateFull = useMemo(() => {
    try {
      const raw = format(parseISO(selectedDateStr), "EEEE, dd 'de' MMMM 'de' yyyy", {
        locale: ptBR
      });
      return raw.charAt(0).toUpperCase() + raw.slice(1);
    } catch {
      return selectedDateStr;
    }
  }, [selectedDateStr]);

  const formattedDateShort = useMemo(() => {
    const [y, m, d] = selectedDateStr.split('-');
    return `${d}/${m}/${y}`;
  }, [selectedDateStr]);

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

  // Construir linhas do dia selecionado
  const { workingRows, offRows, availableSectors } = useMemo(() => {
    const dayShiftByEmp = new Map<string, ShiftEntry>();
    for (const s of storeShifts) {
      if (s.date === selectedDateStr) {
        dayShiftByEmp.set(s.employeeId, s);
      }
    }

    const deptFilteredEmps = selectedDeptId
      ? storeEmployees.filter((e) => e.departmentId === selectedDeptId)
      : storeEmployees;

    const sectorSet = new Set<string>();
    const allRows: DailyRow[] = deptFilteredEmps.map((emp) => {
      const sh = dayShiftByEmp.get(emp.id);
      const status: ShiftStatus = sh?.status || (closedHoliday ? 'FOLGA' : 'TRABALHO');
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
      if (workSector) sectorSet.add(workSector);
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

    const working = filteredRows.filter((r) => r.status === 'TRABALHO');
    const off = filteredRows.filter((r) => r.status !== 'TRABALHO');

    const orderedSectors: string[] = [];
    for (const s of STORE_WORK_SECTORS) {
      if (sectorSet.has(s)) orderedSectors.push(s);
    }
    for (const s of Array.from(sectorSet).sort()) {
      if (!orderedSectors.includes(s)) orderedSectors.push(s);
    }

    return {
      workingRows: working,
      offRows: off,
      availableSectors: orderedSectors
    };
  }, [storeEmployees, storeShifts, selectedDateStr, selectedDeptId, selectedWorkSector, deptNameById, closedHoliday]);

  const aberturaCount = useMemo(
    () => workingRows.filter((r) => r.period === 'abertura').length,
    [workingRows]
  );
  const fechamentoCount = useMemo(
    () => workingRows.filter((r) => r.period === 'fechamento').length,
    [workingRows]
  );

  // Agrupamento final para prévia e PDF
  const groupedWorkingSections = useMemo(() => {
    if (groupMode === 'order') {
      return [
        {
          id: 'all',
          title: 'Colaboradores Escalados no Dia',
          accent: 'slate' as const,
          rows: workingRows
        }
      ];
    }
    if (groupMode === 'period') {
      const abertura = workingRows.filter((r) => r.period === 'abertura');
      const fechamento = workingRows.filter((r) => r.period === 'fechamento');
      const sections: {
        id: string;
        title: string;
        accent: 'amber' | 'blue' | 'slate';
        rows: DailyRow[];
      }[] = [];
      if (abertura.length > 0) {
        sections.push({
          id: 'abertura',
          title: `Turno Manhã / Abertura (${abertura.length})`,
          accent: 'amber',
          rows: abertura
        });
      }
      if (fechamento.length > 0) {
        sections.push({
          id: 'fechamento',
          title: `Turno Fechamento (${fechamento.length})`,
          accent: 'blue',
          rows: fechamento
        });
      }
      return sections;
    }
    // groupMode === 'sector'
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
    return keys.map((sec) => ({
      id: sec,
      title: `${sec} (${bySector.get(sec)!.length})`,
      accent: 'slate' as const,
      rows: bySector.get(sec)!.sort((a, b) => {
        if (a.period !== b.period) return a.period === 'abertura' ? -1 : 1;
        return a.entryTime.localeCompare(b.entryTime);
      })
    }));
  }, [workingRows, groupMode]);

  if (!isOpen) return null;

  const buildDailyPdfHtml = (): string => {
    const issuedAt = format(new Date(), 'dd/MM/yyyy HH:mm', { locale: ptBR });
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
      groupedWorkingSections.length === 0
        ? `<div class="empty-box">${
            closedHoliday
              ? `<strong>${escapeHtml(closedHoliday.name)} — Loja Fechada</strong><br/>Nenhum colaborador escalado para trabalho neste feriado.`
              : 'Nenhum colaborador escalado para trabalho com os filtros selecionados nesta data.'
          }</div>`
        : groupedWorkingSections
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
      includeOffList && offRows.length > 0
        ? `
          <div class="section-block off-block">
            <div class="sec-header sec-off">Folgas e Ausências no Dia (${offRows.length})</div>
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
                ${offRows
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

    const docTitle = `Escala_Diaria_${(storeCode || 'SBF').replace(/[^a-zA-Z0-9_-]/g, '_')}_${selectedDateStr}${
      activeDepartment ? `_${activeDepartment.name.replace(/[^a-zA-Z0-9_-]/g, '_')}` : ''
    }`;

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
    .doc-title {
      font-size: 16px;
      font-weight: 800;
      margin: 0;
      letter-spacing: 0.02em;
    }
    .doc-sub {
      font-size: 10.5px;
      color: #e2e8f0;
      margin-top: 2px;
    }
    .date-box {
      text-align: right;
      background: #1e293b;
      border: 1.5px solid #475569;
      border-radius: 6px;
      padding: 7px 12px;
      min-width: 190px;
    }
    .date-main {
      font-size: 15px;
      font-weight: 800;
      color: #fbbf24;
    }
    .date-sub {
      font-size: 9.5px;
      color: #f8fafc;
      margin-top: 2px;
    }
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
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 10px;
    }
    .kpi {
      border: 1.2px solid #94a3b8;
      border-radius: 5px;
      padding: 6px 10px;
      text-align: center;
      background: #ffffff;
    }
    .kpi-label {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      color: #475569;
      letter-spacing: 0.04em;
    }
    .kpi-val {
      font-size: 16px;
      font-weight: 800;
      margin-top: 1px;
    }
    .kpi-total { border-color: #334155; background: #f1f5f9; }
    .kpi-total .kpi-val { color: #0f172a; }
    .kpi-ab { border-color: #d97706; background: #fffbeb; }
    .kpi-ab .kpi-val { color: #92400e; }
    .kpi-fe { border-color: #0284c7; background: #f0f9ff; }
    .kpi-fe .kpi-val { color: #075985; }
    .kpi-off { border-color: #16a34a; background: #f0fdf4; }
    .kpi-off .kpi-val { color: #166534; }
    .section-block {
      margin-bottom: 11px;
      page-break-inside: auto;
    }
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
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #475569;
    }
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
    tbody td {
      padding: 5.5px 6px;
      border: 1px solid #94a3b8;
      vertical-align: middle;
    }
    tbody tr:nth-child(even) { background: #f8fafc; }
    tbody tr { page-break-inside: avoid; }
    .col-num { text-align: center; font-weight: 700; color: #334155; font-family: Consolas, monospace; }
    .emp-name { font-weight: 700; font-size: 11px; color: #0f172a; }
    .emp-meta { font-size: 9px; color: #475569; margin-top: 1px; }
    .mat { color: #b91c1c; font-weight: 700; font-family: Consolas, monospace; }
    .col-dept { font-size: 9.5px; font-weight: 600; color: #1e293b; }
    .col-period { text-align: center; }
    .pill {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 3px;
      font-size: 8.5px;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    .pill-ab { background: #fef3c7; color: #78350f; border: 1px solid #d97706; }
    .pill-fe { background: #dbeafe; color: #1e3a8a; border: 1px solid #2563eb; }
    .sector-pill {
      display: inline-block;
      background: #e0f2fe;
      color: #0c4a6e;
      border: 1px solid #0284c7;
      border-radius: 3px;
      padding: 1.5px 5px;
      font-size: 9px;
      font-weight: 700;
    }
    .col-time {
      text-align: center;
      font-family: Consolas, 'Courier New', monospace;
      font-size: 11px;
      color: #0f172a;
    }
    .col-break {
      text-align: center;
      font-family: Consolas, 'Courier New', monospace;
      font-size: 9.8px;
      color: #334155;
    }
    .time-custom {
      background: #fef9c3 !important;
      color: #713f12 !important;
    }
    .tag-custom {
      font-size: 7.5px;
      font-weight: 700;
      color: #92400e;
      font-family: 'Segoe UI', Arial, sans-serif;
      margin-top: 1px;
    }
    .tag-sector {
      font-size: 7.5px;
      font-weight: 700;
      color: #0369a1;
      margin-top: 2px;
    }
    .col-notes { font-size: 9.5px; color: #334155; }
    .col-sign { height: 22px; }
    .status-badge {
      display: inline-block;
      padding: 2px 7px;
      border-radius: 4px;
      font-size: 9px;
      font-weight: 700;
    }
    .muted { color: #94a3b8; }
    .empty-box {
      border: 1.5px dashed #94a3b8;
      border-radius: 6px;
      padding: 18px;
      text-align: center;
      color: #334155;
      background: #f8fafc;
      margin-bottom: 12px;
    }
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
    .sig-line {
      width: 230px;
      border-top: 1px solid #0f172a;
      padding-top: 4px;
      text-align: center;
      font-weight: 700;
      color: #0f172a;
    }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <div class="brand-tag">GRUPO SBF • ESCALA DIÁRIA</div>
      <h1 class="doc-title">PROGRAMAÇÃO DO DIA — ${escapeHtml(activeDepartment ? activeDepartment.name.toUpperCase() : 'TODOS OS SETORES')}</h1>
      <div class="doc-sub">${escapeHtml(storeLabel)}</div>
    </div>
    <div class="date-box">
      <div class="date-main">${escapeHtml(formattedDateShort)}</div>
      <div class="date-sub">${escapeHtml(formattedDateFull)}</div>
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
      <div class="kpi-val">${workingRows.length}</div>
    </div>
    <div class="kpi kpi-ab">
      <div class="kpi-label">Manhã / Abertura</div>
      <div class="kpi-val">${aberturaCount}</div>
    </div>
    <div class="kpi kpi-fe">
      <div class="kpi-label">Fechamento</div>
      <div class="kpi-val">${fechamentoCount}</div>
    </div>
    <div class="kpi kpi-off">
      <div class="kpi-label">Folgas / Ausências</div>
      <div class="kpi-val">${offRows.length}</div>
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
</body>
</html>`;
  };

  const handlePrintOrSavePdf = () => {
    const html = buildDailyPdfHtml();
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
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

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        }, 1200);
      }
    }, 250);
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
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* HEADER */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#252B35] bg-[#11161D]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/35 flex items-center justify-center">
              <FileDown className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                PDF da Escala do Dia (Filtrado por Setor)
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                {storeName || 'Filial SBF'} ({storeCode || 'SBF'}) • Gere a folha diária pronta para mural ou entrega por setor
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

        {/* FILTROS */}
        <div className="p-5 border-b border-[#252B35] bg-[#0B0F15] space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* 1. SELETOR DE DIA */}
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

            {/* 3. FILTRO POR LUGAR / POSTO NA LOJA */}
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

          {/* OPÇÕES DE LAYOUT DO PDF */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#9CA3AF] font-semibold mr-1">Organizar PDF:</span>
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
          </div>
        </div>

        {/* PRÉVIA AO VIVO DO DIA */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Resumo Rápido */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-heading font-bold text-[#F5F7FA]">
                {formattedDateFull}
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
                Em Trabalho: <strong className="font-mono">{workingRows.length}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFC400]/10 border border-[#FFC400]/30 text-[#FFC400] font-semibold">
                <Sun className="w-3.5 h-3.5" />
                Manhã: <strong className="font-mono">{aberturaCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#38BDF8]/10 border border-[#38BDF8]/30 text-[#38BDF8] font-semibold">
                <Moon className="w-3.5 h-3.5" />
                Fechamento: <strong className="font-mono">{fechamentoCount}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#00C781]/10 border border-[#00C781]/30 text-[#00C781] font-semibold">
                Folgas/Aus.: <strong className="font-mono">{offRows.length}</strong>
              </span>
            </div>
          </div>

          {isLoadingStoreData ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
              <RefreshCw className="w-4 h-4 animate-spin text-[#38BDF8]" />
              <span>Carregando escala completa do dia...</span>
            </div>
          ) : groupedWorkingSections.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-[#252B35] bg-[#11161D]/50 text-center text-xs text-[#9CA3AF]">
              {closedHoliday
                ? `${closedHoliday.name} — Loja Fechada nesta data.`
                : 'Nenhum colaborador escalado para trabalho neste dia com os filtros selecionados.'}
            </div>
          ) : (
            <div className="space-y-4">
              {groupedWorkingSections.map((sec) => (
                <div
                  key={sec.id}
                  className="rounded-xl border border-[#252B35] overflow-hidden bg-[#11161D]"
                >
                  <div
                    className={`px-3.5 py-2 text-xs font-bold uppercase tracking-wider flex items-center justify-between ${
                      sec.accent === 'amber'
                        ? 'bg-[#FFC400]/15 text-[#FFC400] border-b border-[#FFC400]/30'
                        : sec.accent === 'blue'
                        ? 'bg-[#38BDF8]/15 text-[#38BDF8] border-b border-[#38BDF8]/30'
                        : 'bg-[#161D27] text-[#F5F7FA] border-b border-[#252B35]'
                    }`}
                  >
                    <span>{sec.title}</span>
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

          {/* PRÉVIA DE FOLGAS / AUSÊNCIAS */}
          {includeOffList && offRows.length > 0 && (
            <div className="rounded-xl border border-[#252B35] overflow-hidden bg-[#11161D]">
              <div className="px-3.5 py-2 text-xs font-bold uppercase tracking-wider bg-[#161D27] text-[#9CA3AF] border-b border-[#252B35]">
                Folgas e Ausências no Dia ({offRows.length})
              </div>
              <div className="p-3 flex flex-wrap gap-2">
                {offRows.map((r) => {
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

        {/* FOOTER AÇÕES */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-t border-[#252B35] bg-[#11161D]">
          <p className="text-[11px] text-[#9CA3AF]">
            Layout A4 Retrato em alto contraste — escolha <strong>Salvar como PDF</strong> ou selecione sua impressora na janela que abrir.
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
              disabled={isLoadingStoreData}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B91C1C] text-white text-xs font-bold transition shadow-sm disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>Gerar PDF / Imprimir Dia {String(clampedDay).padStart(2, '0')}/{String(month).padStart(2, '0')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
