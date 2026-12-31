'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AuditActionType,
  AuditLogEntry,
  AuthUser,
  DepartmentInfo,
  EmployeeInfo,
  SHIFT_LABELS,
  ShiftEntry,
  StoreInfo,
  classifyShiftPeriod,
  isAbsenceStatus
} from '@/lib/types';
import { authFetch } from '@/lib/apiClient';
import { collectAllLocalOverrides, mergeAuditLogsWithLocal } from '@/lib/localShiftStore';
import {
  X,
  Database,
  History,
  Building2,
  Users,
  Download,
  Upload,
  RefreshCw,
  Search,
  Cloud,
  CloudOff,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  FileJson,
  ArrowUpRight
} from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface AdminDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  onJumpToStore?: (storeId: string) => void;
  onDataRestored?: () => Promise<void>;
}

interface AdminDataset {
  cloudStatus: {
    enabled: boolean;
    available: boolean;
    backend: string;
    lastError: string | null;
  };
  lastUpdated: string;
  stores: StoreInfo[];
  departments: DepartmentInfo[];
  employees: EmployeeInfo[];
  shifts: ShiftEntry[];
  users: AuthUser[];
  auditLogs: AuditLogEntry[];
}

const ACTION_META: Record<AuditActionType, { label: string; cls: string }> = {
  SHIFT_UPDATE: { label: 'Turno / Horário', cls: 'bg-[#FFC400]/15 text-[#FFC400] border-[#FFC400]/35' },
  SCHEDULE_GENERATE: { label: 'Gerar Escala', cls: 'bg-[#E31B23]/15 text-[#FF5252] border-[#E31B23]/35' },
  COPY_WEEK: { label: 'Copiar Semana', cls: 'bg-[#1683FF]/15 text-[#60A5FA] border-[#1683FF]/35' },
  EMPLOYEE_CREATE: { label: 'Novo Colab.', cls: 'bg-[#00C781]/15 text-[#00C781] border-[#00C781]/35' },
  EMPLOYEE_UPDATE: { label: 'Editar Colab.', cls: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/35' },
  EMPLOYEE_DELETE: { label: 'Excluir Colab.', cls: 'bg-[#E31B23]/15 text-[#FF5252] border-[#E31B23]/35' },
  DEPARTMENT_CREATE: { label: 'Novo Time', cls: 'bg-[#A855F7]/15 text-[#C084FC] border-[#A855F7]/35' },
  DEPARTMENT_UPDATE: { label: 'Editar Time', cls: 'bg-[#A855F7]/15 text-[#C084FC] border-[#A855F7]/35' },
  STORE_CREATE: { label: 'Nova Loja / Backup', cls: 'bg-[#00C781]/15 text-[#00C781] border-[#00C781]/35' },
  STORE_UPDATE: { label: 'Editar Loja', cls: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/35' },
  STORE_DELETE: { label: 'Excluir Loja', cls: 'bg-[#E31B23]/15 text-[#FF5252] border-[#E31B23]/35' },
  USER_UPDATE: { label: 'Acesso / Senha', cls: 'bg-[#FFC400]/15 text-[#FFC400] border-[#FFC400]/35' },
  FEEDBACK_CREATE: { label: 'Novo Feedback', cls: 'bg-[#00C781]/15 text-[#00C781] border-[#00C781]/35' },
  FEEDBACK_UPDATE: { label: 'Assin. Feedback', cls: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/35' },
  FEEDBACK_DELETE: { label: 'Excluir Feedback', cls: 'bg-[#E31B23]/15 text-[#FF5252] border-[#E31B23]/35' }
};

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function escapeCsv(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '""';
  const str = String(val);
  return `"${str.replace(/"/g, '""')}"`;
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.setAttribute('download', filename);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function AdminDataModal({
  isOpen,
  onClose,
  onJumpToStore,
  onDataRestored
}: AdminDataModalProps) {
  const [activeTab, setActiveTab] = useState<'audit' | 'stores' | 'employees' | 'backup'>('audit');
  const [dataset, setDataset] = useState<AdminDataset | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [storeFilter, setStoreFilter] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAllData = async () => {
    setIsLoading(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/admin/data');
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao carregar dados gerais.' });
        return;
      }

      const cloudAvailable = Boolean(data.cloudStatus?.available);
      if (cloudAvailable) {
        setDataset({
          cloudStatus: data.cloudStatus,
          lastUpdated: data.lastUpdated,
          stores: data.stores || [],
          departments: data.departments || [],
          employees: data.employees || [],
          shifts: data.shifts || [],
          users: data.users || [],
          auditLogs: data.auditLogs || []
        });
      } else {
        // Mesclar dados do servidor com TODAS as alterações locais salvas no navegador
        const local = collectAllLocalOverrides();

        const storeMap = new Map<string, StoreInfo>();
        for (const s of (data.stores || []) as StoreInfo[]) storeMap.set(s.id, s);
        for (const s of local.stores) storeMap.set(s.id, s);

        const deptMap = new Map<string, DepartmentInfo>();
        for (const d of (data.departments || []) as DepartmentInfo[]) deptMap.set(d.id, d);
        for (const d of local.departments) deptMap.set(d.id, d);

        const empMap = new Map<string, EmployeeInfo>();
        for (const e of (data.employees || []) as EmployeeInfo[]) {
          if (!local.deletedEmployeeIds.has(e.id)) empMap.set(e.id, e);
        }
        for (const e of local.employees) {
          if (!local.deletedEmployeeIds.has(e.id)) empMap.set(e.id, e);
        }

        const shiftMap = new Map<string, ShiftEntry>();
        for (const sh of (data.shifts || []) as ShiftEntry[]) {
          shiftMap.set(`${sh.employeeId}_${sh.date}`, sh);
        }
        for (const sh of local.shifts) {
          shiftMap.set(`${sh.employeeId}_${sh.date}`, sh);
        }

        setDataset({
          cloudStatus: data.cloudStatus || { enabled: false, available: false, backend: 'none', lastError: null },
          lastUpdated: data.lastUpdated || new Date().toISOString(),
          stores: Array.from(storeMap.values()),
          departments: Array.from(deptMap.values()),
          employees: Array.from(empMap.values()),
          shifts: Array.from(shiftMap.values()),
          users: data.users || [],
          auditLogs: mergeAuditLogsWithLocal(data.auditLogs || [])
        });
      }
    } catch (err) {
      console.error(err);
      setFeedback({ type: 'error', text: 'Falha de conexão ao buscar painel geral de dados.' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadAllData();
    }
  }, [isOpen]);

  const storeById = useMemo(() => {
    const map = new Map<string, StoreInfo>();
    (dataset?.stores || []).forEach((s) => map.set(s.id, s));
    return map;
  }, [dataset?.stores]);

  const deptById = useMemo(() => {
    const map = new Map<string, DepartmentInfo>();
    (dataset?.departments || []).forEach((d) => map.set(d.id, d));
    return map;
  }, [dataset?.departments]);

  const filteredLogs = useMemo(() => {
    const logs = dataset?.auditLogs || [];
    const q = searchTerm.trim().toLowerCase();
    return logs.filter((log) => {
      if (storeFilter && log.storeId !== storeFilter) return false;
      if (!q) return true;
      return (
        log.summary.toLowerCase().includes(q) ||
        log.entityName.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        (log.storeCode && log.storeCode.toLowerCase().includes(q)) ||
        (log.storeName && log.storeName.toLowerCase().includes(q))
      );
    });
  }, [dataset?.auditLogs, storeFilter, searchTerm]);

  const filteredEmployees = useMemo(() => {
    const emps = dataset?.employees || [];
    const q = searchTerm.trim().toLowerCase();
    return emps.filter((emp) => {
      if (storeFilter && emp.storeId !== storeFilter) return false;
      if (!q) return true;
      return (
        emp.name.toLowerCase().includes(q) ||
        emp.matricula.toLowerCase().includes(q) ||
        (emp.role && emp.role.toLowerCase().includes(q)) ||
        (emp.workSector && emp.workSector.toLowerCase().includes(q))
      );
    });
  }, [dataset?.employees, storeFilter, searchTerm]);

  const storeSummaries = useMemo(() => {
    if (!dataset) return [];
    return dataset.stores.map((store) => {
      const storeDepts = dataset.departments.filter((d) => d.storeId === store.id);
      const storeEmps = dataset.employees.filter((e) => e.storeId === store.id);
      const empIds = new Set(storeEmps.map((e) => e.id));
      const storeShifts = dataset.shifts.filter((s) => empIds.has(s.employeeId));
      const abertura = storeEmps.filter((e) => classifyShiftPeriod(e) === 'abertura').length;
      const fechamento = storeEmps.length - abertura;
      const leaves = storeShifts.filter((s) => isAbsenceStatus(s.status)).length;
      const customDays = storeShifts.filter(
        (s) => s.status === 'TRABALHO' && Boolean(s.entryTime || s.exitTime || s.workSector)
      ).length;
      return {
        store,
        deptsCount: storeDepts.length,
        empsCount: storeEmps.length,
        abertura,
        fechamento,
        shiftsCount: storeShifts.length,
        leaves,
        customDays
      };
    });
  }, [dataset]);

  if (!isOpen) return null;

  const dateStamp = format(new Date(), 'yyyy-MM-dd_HHmm');

  const handleDownloadFullJson = () => {
    if (!dataset) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      system: 'Gestor de Escala 5x2 CLT — Grupo SBF',
      stores: dataset.stores,
      departments: dataset.departments,
      employees: dataset.employees,
      shifts: dataset.shifts,
      users: dataset.users,
      auditLogs: dataset.auditLogs
    };
    downloadBlob(
      JSON.stringify(payload, null, 2),
      `Backup_Completo_GrupoSBF_${dateStamp}.json`,
      'application/json;charset=utf-8;'
    );
    setFeedback({
      type: 'success',
      text: `Backup JSON completo baixado (${dataset.stores.length} lojas, ${dataset.employees.length} colaboradores, ${dataset.shifts.length} turnos, ${dataset.auditLogs.length} registros no histórico).`
    });
  };

  const handleExportAuditCsv = () => {
    if (!dataset) return;
    const lines: string[] = [
      ['Data/Hora', 'Responsável (E-mail)', 'Perfil', 'Loja', 'Tipo de Ação', 'Item', 'Resumo da Alteração']
        .map(escapeCsv)
        .join(';')
    ];
    for (const log of dataset.auditLogs) {
      const storeObj = log.storeId ? storeById.get(log.storeId) : undefined;
      const dtStr = (() => {
        try {
          return format(new Date(log.timestamp), 'dd/MM/yyyy HH:mm:ss', { locale: ptBR });
        } catch {
          return log.timestamp;
        }
      })();
      lines.push(
        [
          dtStr,
          log.actorEmail,
          log.actorRole === 'SUPER_ADMIN' ? 'Programador' : 'Filial',
          log.storeCode || storeObj?.code || 'Geral',
          ACTION_META[log.action]?.label || log.action,
          log.entityName,
          log.summary
        ]
          .map(escapeCsv)
          .join(';')
      );
    }
    downloadBlob(
      '\uFEFF' + lines.join('\r\n'),
      `Historico_Alteracoes_GrupoSBF_${dateStamp}.csv`,
      'text/csv;charset=utf-8;'
    );
    setFeedback({ type: 'success', text: 'Planilha CSV do histórico de alterações exportada!' });
  };

  const handleExportAllEmployeesCsv = () => {
    if (!dataset) return;
    const lines: string[] = [
      [
        'Loja (Código)',
        'Loja (Nome)',
        'Time / Setor',
        'Matrícula',
        'Colaborador',
        'Função / Cargo',
        'Lugar / Posto na Loja',
        'Turno',
        'Entrada',
        'Intervalo',
        'Saída',
        '1ª Folga Fixa',
        '2ª Folga (Empresa)'
      ]
        .map(escapeCsv)
        .join(';')
    ];
    for (const emp of dataset.employees) {
      const st = emp.storeId ? storeById.get(emp.storeId) : undefined;
      const dp = deptById.get(emp.departmentId);
      const period = classifyShiftPeriod(emp) === 'abertura' ? 'Abertura' : 'Fechamento';
      lines.push(
        [
          st?.code || '-',
          st?.name || emp.storeName || '-',
          dp?.name || emp.departmentName || '-',
          emp.matricula,
          emp.name,
          emp.role || '-',
          emp.workSector || '-',
          period,
          emp.entryTime || '08:00',
          emp.breakTime || '12:00 - 13:00',
          emp.exitTime || '17:48',
          WEEKDAY_SHORT[emp.preferredWeekdayOff ?? 0],
          emp.secondPreferredWeekdayOff !== null && emp.secondPreferredWeekdayOff !== undefined
            ? WEEKDAY_SHORT[emp.secondPreferredWeekdayOff]
            : 'A escolher'
        ]
          .map(escapeCsv)
          .join(';')
      );
    }
    downloadBlob(
      '\uFEFF' + lines.join('\r\n'),
      `Todos_Colaboradores_GrupoSBF_${dateStamp}.csv`,
      'text/csv;charset=utf-8;'
    );
    setFeedback({ type: 'success', text: 'Planilha CSV com todos os colaboradores de todas as lojas exportada!' });
  };

  const handleExportSpecialShiftsCsv = () => {
    if (!dataset) return;
    const empById = new Map<string, EmployeeInfo>();
    dataset.employees.forEach((e) => empById.set(e.id, e));

    const specialShifts = dataset.shifts
      .filter(
        (s) =>
          isAbsenceStatus(s.status) ||
          Boolean(s.entryTime || s.exitTime || s.workSector) ||
          (s.notes && !s.notes.startsWith('Turno:') && !s.notes.includes('Loja Fechada'))
      )
      .sort((a, b) => a.date.localeCompare(b.date));

    const lines: string[] = [
      ['Data', 'Loja', 'Colaborador', 'Matrícula', 'Status', 'Horário do Dia', 'Setor do Dia', 'Observação']
        .map(escapeCsv)
        .join(';')
    ];

    for (const s of specialShifts) {
      const emp = empById.get(s.employeeId);
      const st = emp?.storeId ? storeById.get(emp.storeId) : undefined;
      const hours =
        s.entryTime || s.exitTime
          ? `${s.entryTime || emp?.entryTime || ''} às ${s.exitTime || emp?.exitTime || ''}${s.breakTime ? ` (Int: ${s.breakTime})` : ''}`
          : 'Padrão';
      lines.push(
        [
          s.date,
          st?.code || '-',
          emp?.name || s.employeeId,
          emp?.matricula || '-',
          SHIFT_LABELS[s.status]?.label || s.status,
          hours,
          s.workSector || emp?.workSector || '-',
          s.notes || ''
        ]
          .map(escapeCsv)
          .join(';')
      );
    }

    downloadBlob(
      '\uFEFF' + lines.join('\r\n'),
      `Ocorrencias_Ferias_Horarios_GrupoSBF_${dateStamp}.csv`,
      'text/csv;charset=utf-8;'
    );
    setFeedback({
      type: 'success',
      text: `Exportadas ${specialShifts.length} ocorrências (Férias, Atestados, Afastamentos, Horários e Setores individuais)!`
    });
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsRestoring(true);
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await authFetch('/api/admin/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed)
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Erro ao restaurar backup.' });
        return;
      }
      setFeedback({
        type: 'success',
        text: `Backup restaurado com sucesso (${data.counts.stores} lojas, ${data.counts.employees} colaboradores, ${data.counts.shifts} turnos)!`
      });
      await loadAllData();
      if (onDataRestored) await onDataRestored();
    } catch {
      setFeedback({ type: 'error', text: 'Arquivo JSON inválido ou erro ao restaurar.' });
    } finally {
      setIsRestoring(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* HEADER */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#252B35] bg-[#11161D] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/35 flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                  Central de Dados & Histórico de Alterações
                </h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/35">
                  Exclusivo Programador
                </span>
              </div>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                Acesso total a todas as lojas, colaboradores, alterações de escala e backups do Grupo SBF
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAllData}
              disabled={isLoading}
              className="p-2 text-[#9CA3AF] hover:text-[#F5F7FA] hover:bg-[#161D27] rounded-xl transition"
              title="Atualizar dados"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-[#9CA3AF] hover:text-[#F5F7FA] hover:bg-[#161D27] rounded-xl transition"
              title="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* BANNER DE STATUS DA NUVEM */}
        {dataset && (
          <div
            className={`px-6 py-2.5 border-b border-[#252B35] text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 ${
              dataset.cloudStatus.available
                ? 'bg-[#00C781]/10 text-[#00C781]'
                : 'bg-[#FFC400]/10 text-[#FFC400]'
            }`}
          >
            <div className="flex items-center gap-2">
              {dataset.cloudStatus.available ? (
                <>
                  <Cloud className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>Nuvem Vercel Ativa ({dataset.cloudStatus.backend}):</strong> todas as alterações feitas por qualquer loja ou aparelho aparecem aqui em tempo real.
                  </span>
                </>
              ) : (
                <>
                  <CloudOff className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>Modo Local ativo:</strong> conecte um banco gratuito (Upstash Redis ou Neon Postgres) na aba <strong>Storage</strong> da Vercel e faça Redeploy para receber em tempo real alterações feitas em outros celulares/PCs das filiais.
                  </span>
                </>
              )}
            </div>
            <span className="font-mono text-[11px] opacity-85">
              {dataset.stores.length} lojas • {dataset.employees.length} colab. • {dataset.auditLogs.length} alterações
            </span>
          </div>
        )}

        {/* TABS */}
        <div className="flex items-center gap-1 border-b border-[#252B35] bg-[#11161D] px-6 overflow-x-auto shrink-0">
          {[
            { id: 'audit', label: `Histórico de Alterações (${dataset?.auditLogs.length || 0})`, icon: History },
            { id: 'stores', label: `Todas as Lojas (${dataset?.stores.length || 0})`, icon: Building2 },
            { id: 'employees', label: `Todos os Colaboradores (${dataset?.employees.length || 0})`, icon: Users },
            { id: 'backup', label: 'Exportar / Backup Completo', icon: Download }
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id as any);
                  setFeedback(null);
                }}
                className={`py-3 px-4 text-xs font-medium border-b-2 transition flex items-center gap-2 whitespace-nowrap ${
                  active
                    ? 'border-[#38BDF8] text-[#F5F7FA] font-semibold'
                    : 'border-transparent text-[#9CA3AF] hover:text-[#F5F7FA]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* FEEDBACK */}
        {feedback && (
          <div
            className={`mx-6 mt-4 p-3 rounded-xl text-xs font-medium border flex items-center gap-2 shrink-0 ${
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

        {/* FILTROS (PARA AUDIT E EMPLOYEES) */}
        {(activeTab === 'audit' || activeTab === 'employees') && dataset && (
          <div className="px-6 pt-4 pb-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                type="text"
                placeholder={
                  activeTab === 'audit'
                    ? 'Buscar por alteração, colaborador, e-mail ou loja...'
                    : 'Buscar por nome, matrícula, cargo ou setor na loja...'
                }
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#050608] text-[#F5F7FA] placeholder-[#9CA3AF]/50 border border-[#252B35] rounded-xl focus:outline-none focus:border-[#38BDF8]"
              />
            </div>
            <select
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl focus:outline-none focus:border-[#38BDF8]"
            >
              <option value="">Todas as Lojas ({dataset.stores.length})</option>
              {dataset.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* CONTEÚDO PRINCIPAL */}
        <div className="p-6 overflow-y-auto flex-1">
          {isLoading && !dataset ? (
            <div className="py-16 flex flex-col items-center justify-center text-[#9CA3AF]">
              <RefreshCw className="w-7 h-7 animate-spin text-[#38BDF8] mb-2" />
              <p className="text-xs">Consolidando todos os dados do sistema...</p>
            </div>
          ) : !dataset ? (
            <p className="text-center text-xs text-[#9CA3AF] py-10">
              Não foi possível carregar os dados.
            </p>
          ) : (
            <>
              {/* TAB 1: HISTÓRICO DE ALTERAÇÕES */}
              {activeTab === 'audit' && (
                <div className="space-y-2.5">
                  {filteredLogs.length === 0 ? (
                    <div className="py-14 text-center border border-dashed border-[#252B35] rounded-xl text-xs text-[#9CA3AF]">
                      Nenhuma alteração registrada ainda para este filtro. Toda alteração de turno, horário, setor, férias, colaborador, time ou loja aparecerá aqui automaticamente.
                    </div>
                  ) : (
                    filteredLogs.map((log) => {
                      const meta = ACTION_META[log.action] || {
                        label: log.action,
                        cls: 'bg-[#11161D] text-[#9CA3AF] border-[#252B35]'
                      };
                      const st = log.storeId ? storeById.get(log.storeId) : undefined;
                      const dtText = (() => {
                        try {
                          return format(new Date(log.timestamp), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
                        } catch {
                          return log.timestamp;
                        }
                      })();
                      return (
                        <div
                          key={log.id}
                          className="p-3.5 rounded-xl bg-[#11161D] border border-[#252B35] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${meta.cls}`}>
                                {meta.label}
                              </span>
                              {(log.storeCode || st?.code) && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#0D1117] text-[#00C781] border border-[#252B35]">
                                  {log.storeCode || st?.code}
                                </span>
                              )}
                              <span className="text-[11px] font-mono text-[#9CA3AF]">{dtText}</span>
                              <span className="text-[11px] text-[#9CA3AF]">
                                por <strong className="text-[#F5F7FA] font-mono">{log.actorEmail}</strong>
                              </span>
                            </div>
                            <p className="text-xs text-[#F5F7FA] leading-relaxed">{log.summary}</p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 2: RESUMO DE TODAS AS LOJAS */}
              {activeTab === 'stores' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {storeSummaries.map((item) => (
                    <div
                      key={item.store.id}
                      className="p-4 rounded-xl bg-[#11161D] border border-[#252B35] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#00C781]">
                              {item.store.code}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#E31B23]/15 text-[#E31B23] border border-[#E31B23]/30 font-semibold uppercase">
                              {item.store.brand}
                            </span>
                          </div>
                          <h4 className="text-sm font-semibold text-[#F5F7FA] mt-0.5">
                            {item.store.name}
                          </h4>
                          <p className="text-[11px] text-[#9CA3AF]">{item.store.city}</p>
                        </div>
                        {onJumpToStore && (
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToStore(item.store.id);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0D1117] hover:bg-[#161D27] border border-[#252B35] hover:border-[#38BDF8] text-[#38BDF8] text-[11px] font-semibold transition"
                          >
                            Abrir
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="p-2 rounded-lg bg-[#0D1117] border border-[#252B35]">
                          <div className="text-base font-mono font-bold text-[#F5F7FA]">
                            {item.empsCount}
                          </div>
                          <div className="text-[10px] text-[#9CA3AF]">
                            Colab. ({item.abertura} Ab / {item.fechamento} Fe)
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-[#0D1117] border border-[#252B35]">
                          <div className="text-base font-mono font-bold text-[#FFC400]">
                            {item.customDays}
                          </div>
                          <div className="text-[10px] text-[#9CA3AF]">Hor./Setor Alt.</div>
                        </div>
                        <div className="p-2 rounded-lg bg-[#0D1117] border border-[#252B35]">
                          <div className="text-base font-mono font-bold text-[#C084FC]">
                            {item.leaves}
                          </div>
                          <div className="text-[10px] text-[#9CA3AF]">Férias/Atest./AF</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* TAB 3: TODOS OS COLABORADORES */}
              {activeTab === 'employees' && (
                <div className="overflow-x-auto rounded-xl border border-[#252B35]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#11161D] text-[#9CA3AF] border-b border-[#252B35]">
                        <th className="px-3 py-2.5 font-semibold">Loja</th>
                        <th className="px-3 py-2.5 font-semibold">Colaborador</th>
                        <th className="px-3 py-2.5 font-semibold">Time / Cargo</th>
                        <th className="px-3 py-2.5 font-semibold">Setor na Loja</th>
                        <th className="px-3 py-2.5 font-semibold">Horário</th>
                        <th className="px-3 py-2.5 font-semibold">Folga Fixa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#252B35]/60">
                      {filteredEmployees.map((emp) => {
                        const st = emp.storeId ? storeById.get(emp.storeId) : undefined;
                        const dp = deptById.get(emp.departmentId);
                        return (
                          <tr key={emp.id} className="hover:bg-[#161D27]/60">
                            <td className="px-3 py-2.5 font-mono text-[#00C781] whitespace-nowrap">
                              {st?.code || '-'}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-[#F5F7FA]">{emp.name}</div>
                              <div className="text-[10.5px] font-mono text-[#E31B23]">{emp.matricula}</div>
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="text-[#F5F7FA]">{dp?.name || emp.departmentName || '-'}</div>
                              <div className="text-[10.5px] text-[#9CA3AF]">{emp.role || '-'}</div>
                            </td>
                            <td className="px-3 py-2.5 text-[#38BDF8]">
                              {emp.workSector || <span className="text-[#9CA3AF]/50">—</span>}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-[#F5F7FA] whitespace-nowrap">
                              {emp.entryTime || '08:00'}–{emp.exitTime || '17:48'}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[#FFC400]">
                              {WEEKDAY_SHORT[emp.preferredWeekdayOff ?? 0]}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 4: EXPORTAR & BACKUP COMPLETO */}
              {activeTab === 'backup' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={handleDownloadFullJson}
                    className="p-5 rounded-xl bg-[#11161D] hover:bg-[#161D27] border border-[#00C781]/35 hover:border-[#00C781] text-left transition space-y-2"
                  >
                    <div className="flex items-center gap-2 text-[#00C781] font-semibold text-sm">
                      <FileJson className="w-5 h-5" />
                      <span>Baixar Backup Completo (JSON)</span>
                    </div>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">
                      Exporta 100% dos dados de todas as lojas: filiais, times, colaboradores, turnos de todos os meses, horários/setores individuais e histórico de auditoria.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportAuditCsv}
                    className="p-5 rounded-xl bg-[#11161D] hover:bg-[#161D27] border border-[#38BDF8]/35 hover:border-[#38BDF8] text-left transition space-y-2"
                  >
                    <div className="flex items-center gap-2 text-[#38BDF8] font-semibold text-sm">
                      <FileSpreadsheet className="w-5 h-5" />
                      <span>Exportar Histórico de Alterações (Excel / CSV)</span>
                    </div>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">
                      Planilha completa com data/hora, e-mail de quem alterou, loja e detalhe exato de cada modificação registrada no sistema.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportAllEmployeesCsv}
                    className="p-5 rounded-xl bg-[#11161D] hover:bg-[#161D27] border border-[#FFC400]/35 hover:border-[#FFC400] text-left transition space-y-2"
                  >
                    <div className="flex items-center gap-2 text-[#FFC400] font-semibold text-sm">
                      <FileSpreadsheet className="w-5 h-5" />
                      <span>Exportar Todos os Colaboradores (Excel / CSV)</span>
                    </div>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">
                      Relatório consolidado de todas as lojas com matrícula, time, função, lugar/setor na loja, turno (Abertura/Fechamento), horários e folgas fixas.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportSpecialShiftsCsv}
                    className="p-5 rounded-xl bg-[#11161D] hover:bg-[#161D27] border border-[#A855F7]/35 hover:border-[#A855F7] text-left transition space-y-2"
                  >
                    <div className="flex items-center gap-2 text-[#C084FC] font-semibold text-sm">
                      <FileSpreadsheet className="w-5 h-5" />
                      <span>Exportar Férias, Atestados, AF e Horários Especiais</span>
                    </div>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">
                      Lista todos os dias de Férias (FE), Atestado (A), Afastamento (AF), jornadas alteradas e setores trocados em todas as filiais.
                    </p>
                  </button>

                  <div className="md:col-span-2 p-5 rounded-xl bg-[#11161D] border border-[#252B35] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-[#F5F7FA] font-semibold text-sm">
                        <Upload className="w-4 h-4 text-[#E31B23]" />
                        <span>Restaurar Backup Completo (JSON)</span>
                      </div>
                      <p className="text-xs text-[#9CA3AF]">
                        Carregue um arquivo `.json` exportado acima para restaurar ou transferir os dados de todas as lojas.
                      </p>
                    </div>
                    <div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,application/json"
                        onChange={handleRestoreFile}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={isRestoring}
                        onClick={() => fileInputRef.current?.click()}
                        className="px-4 py-2.5 rounded-xl bg-[#E31B23] hover:bg-[#B91C1C] text-white text-xs font-semibold transition disabled:opacity-50"
                      >
                        {isRestoring ? 'Restaurando...' : 'Selecionar Backup (.json)'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
