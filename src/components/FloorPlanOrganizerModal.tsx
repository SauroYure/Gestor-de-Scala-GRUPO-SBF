'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  EmployeeInfo,
  STORE_WORK_SECTORS,
  ShiftEntry,
  classifyShiftPeriod,
  classifyShiftPeriodForDay
} from '@/lib/types';
import { authFetch } from '@/lib/apiClient';
import { appendLocalAuditLog } from '@/lib/localShiftStore';
import {
  X,
  MapPin,
  Sun,
  Moon,
  Save,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Users,
  Search
} from 'lucide-react';
import { getDaysInMonth, format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface FloorPlanOrganizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  year: number;
  month: number;
  storeId: string;
  storeName?: string;
  teamName?: string;
  employees: EmployeeInfo[];
  shifts: ShiftEntry[];
  onEmployeesUpdated: (updatedEmployees: EmployeeInfo[]) => void;
  onDailyShiftsUpdated: (updatedShifts: ShiftEntry[]) => void;
}

const SHORT_SECTOR_NAMES: Record<string, string> = {
  'Setor Masculino': 'Masculino',
  'Setor Feminino': 'Feminino',
  'Setor Futebol': 'Futebol',
  'Setor Sala O': 'Sala O',
  'Setor Provador': 'Provador',
  'Setor Caixa': 'Caixa',
  'Setor OMS': 'OMS',
  'Setor Retirada de Pedidos': 'Retirada',
  'Setor Rotativo (Roda Todos os Setores)': 'Rotativo'
};

export default function FloorPlanOrganizerModal({
  isOpen,
  onClose,
  year,
  month,
  storeId,
  storeName,
  teamName,
  employees,
  shifts,
  onEmployeesUpdated,
  onDailyShiftsUpdated
}: FloorPlanOrganizerModalProps) {
  const [mode, setMode] = useState<'default' | 'daily'>('default');
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [sectorFilter, setSectorFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  // Rascunho de setores no modo Padrão Fixo (employeeId -> workSector)
  const [draftDefaultSectors, setDraftDefaultSectors] = useState<Record<string, string>>({});
  // Rascunho de setores no modo Por Dia Específico (employeeId -> workSector)
  const [draftDailySectors, setDraftDailySectors] = useState<Record<string, string>>({});

  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const daysInMonth = useMemo(() => getDaysInMonth(new Date(year, month - 1, 1)), [year, month]);

  const selectedDateStr = useMemo(() => {
    const clampedDay = Math.max(1, Math.min(selectedDay, daysInMonth));
    return `${year}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }, [year, month, selectedDay, daysInMonth]);

  const shiftByEmpAndDate = useMemo(() => {
    const map = new Map<string, ShiftEntry>();
    for (const s of shifts) {
      map.set(`${s.employeeId}_${s.date}`, s);
    }
    return map;
  }, [shifts]);

  // Inicializar rascunhos ao abrir o modal
  useEffect(() => {
    if (!isOpen) return;
    const today = new Date();
    if (today.getFullYear() === year && today.getMonth() + 1 === month) {
      setSelectedDay(today.getDate());
    } else {
      setSelectedDay(1);
    }
    const nextDefault: Record<string, string> = {};
    for (const emp of employees) {
      nextDefault[emp.id] = emp.workSector || '';
    }
    setDraftDefaultSectors(nextDefault);
    setSectorFilter('');
    setSearchQuery('');
    setFeedback(null);
  }, [isOpen, employees, year, month]);

  // Atualizar rascunho diário sempre que o dia selecionado mudar
  useEffect(() => {
    if (!isOpen) return;
    const nextDaily: Record<string, string> = {};
    for (const emp of employees) {
      const sh = shiftByEmpAndDate.get(`${emp.id}_${selectedDateStr}`);
      nextDaily[emp.id] = sh?.workSector || emp.workSector || '';
    }
    setDraftDailySectors(nextDaily);
  }, [isOpen, selectedDateStr, employees, shiftByEmpAndDate]);

  // Lista de colaboradores visíveis conforme o modo (todos no modo padrão, ou só trabalhando no dia)
  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees
      .map((emp) => {
        const dayShift = shiftByEmpAndDate.get(`${emp.id}_${selectedDateStr}`);
        const isWorkingToday = !dayShift || dayShift.status === 'TRABALHO';
        const period =
          mode === 'daily'
            ? classifyShiftPeriodForDay(emp, dayShift)
            : classifyShiftPeriod(emp);
        const currentSector =
          mode === 'daily'
            ? (draftDailySectors[emp.id] ?? dayShift?.workSector ?? emp.workSector ?? '')
            : (draftDefaultSectors[emp.id] ?? emp.workSector ?? '');
        const effectiveEntry =
          mode === 'daily' && dayShift?.entryTime ? dayShift.entryTime : emp.entryTime || '08:00';
        const effectiveExit =
          mode === 'daily' && dayShift?.exitTime ? dayShift.exitTime : emp.exitTime || '17:48';

        return {
          emp,
          dayShift,
          isWorkingToday,
          period,
          currentSector,
          effectiveEntry,
          effectiveExit
        };
      })
      .filter((item) => {
        if (mode === 'daily' && !item.isWorkingToday) return false;
        if (sectorFilter === '__UNASSIGNED__' && item.currentSector !== '') return false;
        if (sectorFilter && sectorFilter !== '__UNASSIGNED__' && item.currentSector !== sectorFilter) {
          return false;
        }
        if (q) {
          return (
            item.emp.name.toLowerCase().includes(q) ||
            item.emp.matricula.toLowerCase().includes(q) ||
            (item.emp.role && item.emp.role.toLowerCase().includes(q)) ||
            item.currentSector.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [
    employees,
    shiftByEmpAndDate,
    selectedDateStr,
    mode,
    draftDailySectors,
    draftDefaultSectors,
    sectorFilter,
    searchQuery
  ]);

  // Contagem por setor (Manhã vs Fechamento) considerando todos os colaboradores ativos no modo atual
  const sectorSummary = useMemo(() => {
    const allInScope = employees
      .map((emp) => {
        const dayShift = shiftByEmpAndDate.get(`${emp.id}_${selectedDateStr}`);
        const isWorkingToday = !dayShift || dayShift.status === 'TRABALHO';
        const period =
          mode === 'daily'
            ? classifyShiftPeriodForDay(emp, dayShift)
            : classifyShiftPeriod(emp);
        const sector =
          mode === 'daily'
            ? (draftDailySectors[emp.id] ?? dayShift?.workSector ?? emp.workSector ?? '')
            : (draftDefaultSectors[emp.id] ?? emp.workSector ?? '');
        return { isWorkingToday, period, sector };
      })
      .filter((x) => (mode === 'daily' ? x.isWorkingToday : true));

    const counts: Record<string, { manha: number; fechamento: number }> = {};
    for (const s of STORE_WORK_SECTORS) {
      counts[s] = { manha: 0, fechamento: 0 };
    }
    counts['__UNASSIGNED__'] = { manha: 0, fechamento: 0 };

    for (const item of allInScope) {
      const key = item.sector && counts[item.sector] ? item.sector : '__UNASSIGNED__';
      if (item.period === 'abertura') counts[key].manha++;
      else counts[key].fechamento++;
    }
    return counts;
  }, [employees, shiftByEmpAndDate, selectedDateStr, mode, draftDailySectors, draftDefaultSectors]);

  const manhaList = useMemo(
    () =>
      visibleEntries
        .filter((x) => x.period === 'abertura')
        .sort((a, b) => (a.currentSector || 'ZZZ').localeCompare(b.currentSector || 'ZZZ') || a.emp.name.localeCompare(b.emp.name)),
    [visibleEntries]
  );

  const fechamentoList = useMemo(
    () =>
      visibleEntries
        .filter((x) => x.period === 'fechamento')
        .sort((a, b) => (a.currentSector || 'ZZZ').localeCompare(b.currentSector || 'ZZZ') || a.emp.name.localeCompare(b.emp.name)),
    [visibleEntries]
  );

  // Detectar quantas alterações pendentes existem
  const pendingChangesCount = useMemo(() => {
    let count = 0;
    if (mode === 'default') {
      for (const emp of employees) {
        const orig = emp.workSector || '';
        const next = (draftDefaultSectors[emp.id] ?? orig).trim();
        if (next !== orig) count++;
      }
    } else {
      for (const emp of employees) {
        const sh = shiftByEmpAndDate.get(`${emp.id}_${selectedDateStr}`);
        if (sh && sh.status !== 'TRABALHO') continue;
        const orig = sh?.workSector || emp.workSector || '';
        const next = (draftDailySectors[emp.id] ?? orig).trim();
        if (next !== orig) count++;
      }
    }
    return count;
  }, [mode, employees, draftDefaultSectors, draftDailySectors, shiftByEmpAndDate, selectedDateStr]);

  if (!isOpen) return null;

  const handleSectorChange = (empId: string, sector: string) => {
    setFeedback(null);
    if (mode === 'default') {
      setDraftDefaultSectors((prev) => ({ ...prev, [empId]: sector }));
    } else {
      setDraftDailySectors((prev) => ({ ...prev, [empId]: sector }));
    }
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    setFeedback(null);

    try {
      if (mode === 'default') {
        const changedEmps = employees.filter((emp) => {
          const orig = emp.workSector || '';
          const next = (draftDefaultSectors[emp.id] ?? orig).trim();
          return next !== orig;
        });

        if (changedEmps.length === 0) {
          setFeedback({ type: 'success', text: 'Nenhuma alteração pendente para salvar.' });
          return;
        }

        const savedResults: EmployeeInfo[] = [];
        let failedCount = 0;
        for (const emp of changedEmps) {
          const nextSector = (draftDefaultSectors[emp.id] || '').trim() || null;
          const res = await authFetch('/api/employees', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: emp.id,
              name: emp.name,
              matricula: emp.matricula,
              role: emp.role ?? null,
              workSector: nextSector,
              storeId: emp.storeId || storeId,
              departmentId: emp.departmentId,
              entryTime: emp.entryTime,
              breakTime: emp.breakTime,
              exitTime: emp.exitTime,
              preferredWeekdayOff: emp.preferredWeekdayOff,
              secondPreferredWeekdayOff: emp.secondPreferredWeekdayOff,
              applyToSchedule: false
            })
          });
          if (res.ok) {
            const data = await res.json();
            if (data.auditLog) appendLocalAuditLog(data.auditLog);
            if (data.employee) {
              savedResults.push(data.employee);
            }
          } else {
            failedCount++;
          }
        }

        if (savedResults.length > 0) {
          onEmployeesUpdated(savedResults);
        }
        if (failedCount > 0) {
          setFeedback({
            type: 'error',
            text:
              savedResults.length > 0
                ? `${savedResults.length} salvo(s), mas ${failedCount} alteração(ões) não puderam ser gravadas no banco. Tente novamente.`
                : 'Não foi possível salvar os lugares no banco de dados. Tente novamente.'
          });
        } else {
          setFeedback({
            type: 'success',
            text: `Lugares salvos com sucesso para ${savedResults.length} colaborador(es) (Manhã & Fechamento)!`
          });
        }
      } else {
        // Modo por Dia Específico
        const changedDaily = employees.filter((emp) => {
          const sh = shiftByEmpAndDate.get(`${emp.id}_${selectedDateStr}`);
          if (sh && sh.status !== 'TRABALHO') return false;
          const orig = sh?.workSector || emp.workSector || '';
          const next = (draftDailySectors[emp.id] ?? orig).trim();
          return next !== orig;
        });

        if (changedDaily.length === 0) {
          setFeedback({ type: 'success', text: 'Nenhuma alteração pendente neste dia.' });
          return;
        }

        const savedShifts: ShiftEntry[] = [];
        let failedDailyCount = 0;
        for (const emp of changedDaily) {
          const existing = shiftByEmpAndDate.get(`${emp.id}_${selectedDateStr}`);
          const nextSectorRaw = (draftDailySectors[emp.id] || '').trim();
          const defaultSector = emp.workSector || '';
          const sectorToPersist = nextSectorRaw === defaultSector ? null : nextSectorRaw || null;

          const res = await authFetch('/api/schedule', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              employeeId: emp.id,
              date: selectedDateStr,
              status: 'TRABALHO',
              notes: existing?.notes ?? undefined,
              entryTime: existing?.entryTime ?? undefined,
              breakTime: existing?.breakTime ?? undefined,
              exitTime: existing?.exitTime ?? undefined,
              workSector: sectorToPersist,
              year,
              month,
              storeId
            })
          });

          if (res.ok) {
            const data = await res.json();
            if (data.auditLog) appendLocalAuditLog(data.auditLog);
            savedShifts.push(
              data.shift || {
                employeeId: emp.id,
                date: selectedDateStr,
                status: 'TRABALHO',
                notes: existing?.notes ?? null,
                entryTime: existing?.entryTime ?? null,
                breakTime: existing?.breakTime ?? null,
                exitTime: existing?.exitTime ?? null,
                workSector: sectorToPersist
              }
            );
          } else {
            failedDailyCount++;
          }
        }

        if (savedShifts.length > 0) {
          onDailyShiftsUpdated(savedShifts);
        }

        if (failedDailyCount > 0) {
          setFeedback({
            type: 'error',
            text:
              savedShifts.length > 0
                ? `${savedShifts.length} salvo(s), mas ${failedDailyCount} não puderam ser gravados no banco. Tente novamente.`
                : 'Não foi possível salvar a organização diária no banco de dados. Tente novamente.'
          });
        } else {
          setFeedback({
            type: 'success',
            text: `Organização do dia ${format(parseISO(selectedDateStr), 'dd/MM/yyyy')} salva para ${savedShifts.length} colaborador(es)!`
          });
        }
      }
    } catch (err) {
      console.error(err);
      setFeedback({ type: 'error', text: 'Erro de conexão ao salvar a organização dos lugares.' });
    } finally {
      setIsSaving(false);
    }
  };

  const renderEmployeeRow = (item: typeof manhaList[number], accentColor: 'amber' | 'sky') => {
    const { emp, currentSector, effectiveEntry, effectiveExit } = item;
    const origSector =
      mode === 'daily'
        ? (item.dayShift?.workSector || emp.workSector || '')
        : (emp.workSector || '');
    const isModified = currentSector.trim() !== origSector;

    return (
      <div
        key={emp.id}
        className={`p-3 rounded-xl border transition space-y-2 ${
          isModified
            ? accentColor === 'amber'
              ? 'bg-[#FFC400]/10 border-[#FFC400]/50'
              : 'bg-[#38BDF8]/10 border-[#38BDF8]/50'
            : 'bg-[#11161D] border-[#252B35] hover:border-[#3E4756]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-[#F5F7FA] truncate" title={emp.name}>
                {emp.name}
              </span>
              {isModified && (
                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-[#00C781]/20 text-[#00C781] border border-[#00C781]/40">
                  Alterado
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-[#9CA3AF] flex items-center gap-1.5 mt-0.5 flex-wrap">
              <span className="font-mono text-[#E31B23]">{emp.matricula}</span>
              <span>•</span>
              <span className="font-mono text-[#F5F7FA]">{effectiveEntry}–{effectiveExit}</span>
              {emp.role && (
                <>
                  <span>•</span>
                  <span className="truncate max-w-[140px]">{emp.role}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* SELETOR RÁPIDO DO LUGAR NA LOJA */}
        <div className="flex items-center gap-2">
          <MapPin
            className={`w-3.5 h-3.5 shrink-0 ${
              currentSector
                ? accentColor === 'amber'
                  ? 'text-[#FFC400]'
                  : 'text-[#38BDF8]'
                : 'text-[#9CA3AF]/50'
            }`}
          />
          <select
            value={currentSector}
            onChange={(e) => handleSectorChange(emp.id, e.target.value)}
            className={`flex-1 px-2.5 py-1.5 text-xs rounded-lg border bg-[#050608] text-[#F5F7FA] focus:outline-none transition ${
              currentSector
                ? accentColor === 'amber'
                  ? 'border-[#FFC400]/45 focus:border-[#FFC400]'
                  : 'border-[#38BDF8]/45 focus:border-[#38BDF8]'
                : 'border-[#252B35] focus:border-[#E31B23]'
            }`}
          >
            <option value="">— Sem setor definido —</option>
            {STORE_WORK_SECTORS.map((sec) => (
              <option key={sec} value={sec} className="bg-[#0D1117] text-[#F5F7FA]">
                {sec}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* HEADER */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#252B35] bg-[#11161D] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFC400]/15 text-[#FFC400] border border-[#FFC400]/35 flex items-center justify-center">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                Organizar Lugares — Manhã (Abertura) & Fechamento
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                {storeName || 'Filial ativa'}
                {teamName ? ` • Time: ${teamName}` : ' • Todos os Times'} • Distribua os colaboradores nos setores da loja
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

        {/* BARRA DE MODO (PADRÃO DA EQUIPE VS DIA ESPECÍFICO) + BUSCA */}
        <div className="px-6 py-3.5 border-b border-[#252B35] bg-[#11161D]/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMode('default');
                setFeedback(null);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5 ${
                mode === 'default'
                  ? 'bg-[#E31B23] text-white border-[#E31B23]'
                  : 'bg-[#0D1117] text-[#9CA3AF] hover:text-[#F5F7FA] border-[#252B35]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Padrão Fixo da Equipe
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('daily');
                setFeedback(null);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5 ${
                mode === 'daily'
                  ? 'bg-[#38BDF8] text-[#050608] border-[#38BDF8]'
                  : 'bg-[#0D1117] text-[#9CA3AF] hover:text-[#F5F7FA] border-[#252B35]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Organizar por Dia Específico
            </button>

            {mode === 'daily' && (
              <div className="flex items-center gap-1.5 bg-[#050608] px-2.5 py-1.5 rounded-xl border border-[#38BDF8]/40">
                <span className="text-[11px] text-[#38BDF8] font-medium">Dia:</span>
                <select
                  value={selectedDay}
                  onChange={(e) => setSelectedDay(Number(e.target.value))}
                  className="bg-transparent text-xs font-mono font-semibold text-[#F5F7FA] focus:outline-none"
                >
                  {Array.from({ length: daysInMonth }, (_, i) => {
                    const d = i + 1;
                    const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                    const label = format(parseISO(iso), "dd/MM (EEE)", { locale: ptBR });
                    return (
                      <option key={d} value={d} className="bg-[#0D1117] text-[#F5F7FA]">
                        {label}
                      </option>
                    );
                  })}
                </select>
              </div>
            )}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              placeholder="Buscar colaborador ou setor..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#050608] text-[#F5F7FA] placeholder-[#9CA3AF]/50 border border-[#252B35] rounded-xl focus:outline-none focus:border-[#FFC400]"
            />
          </div>
        </div>

        {/* RESUMO DE COBERTURA POR SETOR (CLICÁVEL PARA FILTRAR) */}
        <div className="px-6 py-3 border-b border-[#252B35] bg-[#0B0F15] shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSectorFilter('')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                sectorFilter === ''
                  ? 'bg-[#F5F7FA] text-[#050608] border-[#F5F7FA]'
                  : 'bg-[#11161D] text-[#9CA3AF] hover:text-[#F5F7FA] border-[#252B35]'
              }`}
            >
              Todos
            </button>
            {STORE_WORK_SECTORS.map((sec) => {
              const cnt = sectorSummary[sec] || { manha: 0, fechamento: 0 };
              const active = sectorFilter === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setSectorFilter(active ? '' : sec)}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] border transition flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-[#F5F7FA] font-semibold'
                      : 'bg-[#11161D] border-[#252B35] text-[#9CA3AF] hover:text-[#F5F7FA]'
                  }`}
                  title={`${sec}: ${cnt.manha} na Manhã • ${cnt.fechamento} no Fechamento`}
                >
                  <span>{SHORT_SECTOR_NAMES[sec] || sec}</span>
                  <span className="font-mono text-[#FFC400] font-bold">{cnt.manha}M</span>
                  <span className="text-[#252B35]">/</span>
                  <span className="font-mono text-[#38BDF8] font-bold">{cnt.fechamento}F</span>
                </button>
              );
            })}
            {(sectorSummary['__UNASSIGNED__']?.manha || 0) +
              (sectorSummary['__UNASSIGNED__']?.fechamento || 0) >
              0 && (
              <button
                type="button"
                onClick={() =>
                  setSectorFilter(sectorFilter === '__UNASSIGNED__' ? '' : '__UNASSIGNED__')
                }
                className={`px-2.5 py-1 rounded-lg text-[10.5px] border transition flex items-center gap-1.5 ${
                  sectorFilter === '__UNASSIGNED__'
                    ? 'bg-[#E31B23]/20 border-[#E31B23] text-[#FF5252] font-semibold'
                    : 'bg-[#11161D] border-[#E31B23]/30 text-[#FF5252]/80 hover:text-[#FF5252]'
                }`}
              >
                <span>Sem setor</span>
                <span className="font-mono font-bold">
                  {(sectorSummary['__UNASSIGNED__']?.manha || 0) +
                    (sectorSummary['__UNASSIGNED__']?.fechamento || 0)}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* FEEDBACK */}
        {feedback && (
          <div
            className={`mx-6 mt-3 p-3 rounded-xl text-xs font-medium border flex items-center gap-2 shrink-0 ${
              feedback.type === 'success'
                ? 'bg-[#00C781]/10 text-[#00C781] border-[#00C781]/30'
                : 'bg-[#E31B23]/10 text-[#FF5252] border-[#E31B23]/30'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* DUAS COLUNAS: MANHÃ (ABERTURA) E FECHAMENTO */}
        <div className="p-6 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* COLUNA 1: MANHÃ / ABERTURA */}
            <div className="space-y-3">
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#FFC400]/10 border border-[#FFC400]/35">
                <div className="flex items-center gap-2 text-[#FFC400] font-heading font-bold text-sm">
                  <Sun className="w-4 h-4" />
                  <span>Manhã / Abertura</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-md text-xs font-mono font-bold bg-[#FFC400]/20 text-[#FFC400]">
                  {manhaList.length} {manhaList.length === 1 ? 'pessoa' : 'pessoas'}
                </span>
              </div>

              {manhaList.length === 0 ? (
                <div className="p-6 text-center rounded-xl border border-dashed border-[#252B35] text-xs text-[#9CA3AF]">
                  Nenhum colaborador da Manhã neste filtro.
                </div>
              ) : (
                <div className="space-y-2">
                  {manhaList.map((item) => renderEmployeeRow(item, 'amber'))}
                </div>
              )}
            </div>

            {/* COLUNA 2: FECHAMENTO */}
            <div className="space-y-3">
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#38BDF8]/10 border border-[#38BDF8]/35">
                <div className="flex items-center gap-2 text-[#38BDF8] font-heading font-bold text-sm">
                  <Moon className="w-4 h-4" />
                  <span>Fechamento</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-md text-xs font-mono font-bold bg-[#38BDF8]/20 text-[#38BDF8]">
                  {fechamentoList.length} {fechamentoList.length === 1 ? 'pessoa' : 'pessoas'}
                </span>
              </div>

              {fechamentoList.length === 0 ? (
                <div className="p-6 text-center rounded-xl border border-dashed border-[#252B35] text-xs text-[#9CA3AF]">
                  Nenhum colaborador do Fechamento neste filtro.
                </div>
              ) : (
                <div className="space-y-2">
                  {fechamentoList.map((item) => renderEmployeeRow(item, 'sky'))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RODAPÉ COM SALVAMENTO EM LOTE */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-[#252B35] bg-[#11161D] shrink-0">
          <div className="text-xs text-[#9CA3AF]">
            {pendingChangesCount > 0 ? (
              <span className="text-[#FFC400] font-semibold">
                {pendingChangesCount} alteração(ões) pendente(s) — clique em salvar para aplicar.
              </span>
            ) : (
              <span>
                {mode === 'default'
                  ? 'Alterar o setor padrão mantém todas as folgas 5x2 intactas.'
                  : `Mostrando apenas quem está escalado para trabalhar em ${format(parseISO(selectedDateStr), 'dd/MM/yyyy')}.`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA] transition"
            >
              Fechar
            </button>
            <button
              type="button"
              disabled={isSaving || pendingChangesCount === 0}
              onClick={handleSaveAll}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#00C781] hover:bg-[#00A86B] text-[#050608] text-xs font-bold rounded-xl transition disabled:opacity-45"
            >
              <Save className="w-4 h-4" />
              {isSaving
                ? 'Salvando...'
                : pendingChangesCount > 0
                  ? `Salvar ${pendingChangesCount} Alteração(ões)`
                  : 'Tudo Salvo'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
