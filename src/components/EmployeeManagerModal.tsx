'use client';

import React, { useState, useEffect } from 'react';
import {
  EmployeeInfo,
  DepartmentInfo,
  StoreInfo,
  ScheduleRegime,
  ShiftEntry,
  STORE_WORK_SECTORS,
  isAbsenceStatus
} from '@/lib/types';
import { authFetch } from '@/lib/apiClient';
import { appendLocalAuditLog } from '@/lib/localShiftStore';
import {
  UserPlus,
  Trash2,
  X,
  Users,
  Briefcase,
  Hash,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Pencil,
  Plus,
  Layers,
  Building2,
  Clock,
  MapPin
} from 'lucide-react';

interface EmployeeManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  year?: number;
  month?: number;
  stores?: StoreInfo[];
  defaultStoreId?: string;
  defaultDepartmentId?: string;
  isSuperAdmin?: boolean;
  departments?: DepartmentInfo[];
  employees: EmployeeInfo[];
  existingShifts?: ShiftEntry[];
  employeeToEdit?: EmployeeInfo | null;
  onEmployeeAddedOrRemoved: () => Promise<void>;
  onEmployeeSaved?: (
    employee: EmployeeInfo,
    updatedShifts?: ShiftEntry[],
    nextMonth?: { year: number; month: number; shifts: ShiftEntry[] }
  ) => void;
  onEmployeeDeleted?: (employeeId: string) => void;
}

const MONTH_NAMES_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const WEEKDAY_OPTIONS = [
  { value: 0, label: 'Domingo' },
  { value: 1, label: 'Segunda-feira' },
  { value: 2, label: 'Terça-feira' },
  { value: 3, label: 'Quarta-feira' },
  { value: 4, label: 'Quinta-feira' },
  { value: 5, label: 'Sexta-feira' },
  { value: 6, label: 'Sábado' }
];

const STORE_ROLES_PRESETS = [
  'Autosserviço (Abertura)',
  'Autosserviço (Fechamento)',
  'Calçados (Abertura)',
  'Calçados (Fechamento)',
  'Líder de Estoque',
  'Estoquista',
  'Supervisor VM',
  'Operador(a) de Caixa',
  'Extra (Abertura)',
  'Extra (Fechamento)',
  'Líder de Loja'
];

const SHIFT_PRESETS = [
  {
    label: 'Abertura Especial (07:50 às 18:05)',
    entry: '07:50',
    breakT: '12:00 - 13:00',
    exit: '18:05',
    desc: '5x2 Abertura Estendida / Recebimento'
  },
  {
    label: 'Estoque / VM (08:50 às 18:05)',
    entry: '08:50',
    breakT: '13:00 - 14:00',
    exit: '18:05',
    desc: '5x2 Estoque e Visual Merchandising' 
  },
  {
    label: 'Abertura Estendida (08:50 às 19:05)',
    entry: '08:50',
    breakT: '13:00 - 14:00',
    exit: '19:05',
    desc: '5x2 Abertura Estendida'
  },
  {
    label: 'Abertura Autosserviço (09:50 às 19:05)',
    entry: '09:50',
    breakT: '14:00 - 15:00',
    exit: '19:05',
    desc: '5x2 Abertura / Horário Único'
  },
  {
    label: 'Abertura Estendida (09:50 às 20:05)',
    entry: '09:50',
    breakT: '14:00 - 15:00',
    exit: '20:05',
    desc: '5x2 Abertura / Datas Especiais'
  },
  {
    label: 'Fechamento Autosserviço (13:27 às 22:30)',
    entry: '13:27',
    breakT: '17:00 - 18:00',
    exit: '22:30',
    desc: '5x2 Fechamento Padrão'
  },
  {
    label: 'Fechamento Estendido (13:27 às 23:30)',
    entry: '13:27',
    breakT: '17:00 - 18:00',
    exit: '23:30',
    desc: '5x2 Fechamento Estendido'
  },
  {
    label: 'Fechamento Estendido (14:27 às 23:30)',
    entry: '14:27',
    breakT: '18:00 - 19:00',
    exit: '23:30',
    desc: '5x2 Horário Estendido / Datas Especiais'
  }
];

export default function EmployeeManagerModal({
  isOpen,
  onClose,
  year,
  month,
  stores = [],
  defaultStoreId,
  defaultDepartmentId,
  isSuperAdmin = false,
  departments = [],
  employees,
  existingShifts = [],
  employeeToEdit,
  onEmployeeAddedOrRemoved,
  onEmployeeSaved,
  onEmployeeDeleted
}: EmployeeManagerModalProps) {
  const [activeTab, setActiveTab] = useState<'form' | 'list'>('form');
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [matricula, setMatricula] = useState('');
  const [role, setRole] = useState('');
  const [workSector, setWorkSector] = useState('');
  const [storeId, setStoreId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [entryTime, setEntryTime] = useState('08:00');
  const [breakTime, setBreakTime] = useState('12:00 - 13:00');
  const [exitTime, setExitTime] = useState('17:48');
  const [preferredWeekdayOff, setPreferredWeekdayOff] = useState(0);
  const [secondPreferredWeekdayOff, setSecondPreferredWeekdayOff] = useState<number | null>(null);
  const [applyToMonthSchedule, setApplyToMonthSchedule] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Carregar dados de colaborador quando employeeToEdit mudar
  useEffect(() => {
    if (employeeToEdit) {
      setEditingId(employeeToEdit.id);
      setName(employeeToEdit.name);
      setMatricula(employeeToEdit.matricula);
      setRole(employeeToEdit.role || '');
      setWorkSector(employeeToEdit.workSector || '');
      setStoreId(employeeToEdit.storeId || defaultStoreId || stores[0]?.id || '');
      setDepartmentId(employeeToEdit.departmentId || departments[0]?.id || '');
      setEntryTime(employeeToEdit.entryTime || '08:00');
      setBreakTime(employeeToEdit.breakTime || '12:00 - 13:00');
      setExitTime(employeeToEdit.exitTime || '17:48');
      const off1 = employeeToEdit.preferredWeekdayOff ?? 0;
      const off2 =
        employeeToEdit.secondPreferredWeekdayOff !== undefined &&
        employeeToEdit.secondPreferredWeekdayOff !== null &&
        employeeToEdit.secondPreferredWeekdayOff !== off1
          ? employeeToEdit.secondPreferredWeekdayOff
          : null;
      setPreferredWeekdayOff(off1);
      setSecondPreferredWeekdayOff(off2);
      setApplyToMonthSchedule(true);
      setActiveTab('form');
      setErrorMessage(null);
      setSuccessMessage(null);
    } else {
      resetForm();
    }
  }, [employeeToEdit, isOpen, departments, defaultStoreId, stores]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setMatricula('');
    setRole('');
    setWorkSector('');
    setStoreId(defaultStoreId || stores[0]?.id || '');
    const initialDeptId = defaultDepartmentId || departments[0]?.id || '';
    setDepartmentId(initialDeptId);
    const deptObj = departments.find((d) => d.id === initialDeptId);
    setEntryTime(deptObj?.defaultEntryTime || '08:00');
    setBreakTime(deptObj?.defaultBreakTime || '12:00 - 13:00');
    setExitTime(deptObj?.defaultExitTime || '17:48');
    setPreferredWeekdayOff(0);
    setSecondPreferredWeekdayOff(null);
    setApplyToMonthSchedule(true);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleStartEdit = (emp: EmployeeInfo) => {
    setEditingId(emp.id);
    setName(emp.name);
    setMatricula(emp.matricula);
    setRole(emp.role || '');
    setWorkSector(emp.workSector || '');
    setStoreId(emp.storeId || defaultStoreId || stores[0]?.id || '');
    setDepartmentId(emp.departmentId || departments[0]?.id || '');
    setEntryTime(emp.entryTime || '08:00');
    setBreakTime(emp.breakTime || '12:00 - 13:00');
    setExitTime(emp.exitTime || '17:48');
    const off1 = emp.preferredWeekdayOff ?? 0;
    const off2 =
      emp.secondPreferredWeekdayOff !== undefined &&
      emp.secondPreferredWeekdayOff !== null &&
      emp.secondPreferredWeekdayOff !== off1
        ? emp.secondPreferredWeekdayOff
        : null;
    setPreferredWeekdayOff(off1);
    setSecondPreferredWeekdayOff(off2);
    setApplyToMonthSchedule(true);
    setActiveTab('form');
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!name.trim() || !matricula.trim()) {
      setErrorMessage('Por favor, preencha o Nome e a Matrícula do colaborador.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingId) {
        // MODO EDIÇÃO (PUT)
        const existingLeaves = existingShifts.filter(
          (s) => s.employeeId === editingId && isAbsenceStatus(s.status)
        );
        const res = await authFetch('/api/employees', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: editingId,
            name: name.trim(),
            matricula: matricula.trim().toUpperCase(),
            role: role.trim() || null,
            workSector: workSector.trim() || null,
            storeId: storeId || undefined,
            departmentId: departmentId || undefined,
            regime: '5x2' as ScheduleRegime,
            entryTime: entryTime.trim() || '08:00',
            breakTime: breakTime.trim() || '12:00 - 13:00',
            exitTime: exitTime.trim() || '17:48',
            preferredWeekdayOff,
            secondPreferredWeekdayOff,
            year,
            month,
            applyToSchedule: applyToMonthSchedule,
            existingLeaves
          })
        });

        const data = await res.json();
        if (res.ok) {
          if (data.auditLog) appendLocalAuditLog(data.auditLog);
          const scheduleUpdated = Array.isArray(data.updatedShifts) && data.updatedShifts.length > 0;
          setSuccessMessage(
            scheduleUpdated
              ? `Colaborador "${data.employee.name}" atualizado e escala do mês atualizada automaticamente!`
              : `Colaborador "${data.employee.name}" atualizado com sucesso no regime 5x2!`
          );
          if (onEmployeeSaved && data.employee) {
            const nextMonthPayload =
              Array.isArray(data.nextMonthShifts) && data.nextMonthShifts.length > 0 && data.nextYear && data.nextMonth
                ? { year: data.nextYear, month: data.nextMonth, shifts: data.nextMonthShifts }
                : undefined;
            onEmployeeSaved(data.employee, data.updatedShifts, nextMonthPayload);
          } else {
            await onEmployeeAddedOrRemoved();
          }
          // Fecha automaticamente para exibir a mudança imediata na escala do mês
          onClose();
        } else {
          setErrorMessage(data.error || 'Erro ao atualizar colaborador.');
        }
      } else {
        // MODO CRIAÇÃO (POST)
        const res = await authFetch('/api/employees', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name.trim(),
            matricula: matricula.trim().toUpperCase(),
            role: role.trim() || undefined,
            workSector: workSector.trim() || null,
            storeId: storeId || undefined,
            departmentId: departmentId || undefined,
            regime: '5x2' as ScheduleRegime,
            entryTime: entryTime.trim() || '08:00',
            breakTime: breakTime.trim() || '12:00 - 13:00',
            exitTime: exitTime.trim() || '17:48',
            preferredWeekdayOff,
            secondPreferredWeekdayOff,
            year,
            month
          })
        });

        const data = await res.json();
        if (res.ok) {
          if (data.auditLog) appendLocalAuditLog(data.auditLog);
          setSuccessMessage(`Colaborador "${data.employee.name}" cadastrado e escala 5x2 gerada automaticamente!`);
          resetForm();
          if (onEmployeeSaved && data.employee) {
            const nextMonthPayload =
              Array.isArray(data.nextMonthShifts) && data.nextMonthShifts.length > 0 && data.nextYear && data.nextMonth
                ? { year: data.nextYear, month: data.nextMonth, shifts: data.nextMonthShifts }
                : undefined;
            onEmployeeSaved(data.employee, data.updatedShifts, nextMonthPayload);
          } else {
            await onEmployeeAddedOrRemoved();
          }
        } else {
          setErrorMessage(data.error || 'Erro ao cadastrar colaborador.');
        }
      }
    } catch (err) {
      console.error(err);
      setErrorMessage('Erro de conexão ao salvar colaborador.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string, empName: string) => {
    if (!confirm(`Tem certeza que deseja remover o colaborador "${empName}" da escala?`)) return;

    try {
      const res = await authFetch(`/api/employees?id=${id}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        const delData = await res.json().catch(() => ({}));
        if (delData?.auditLog) appendLocalAuditLog(delData.auditLog);
        if (editingId === id) resetForm();
        if (onEmployeeDeleted) {
          onEmployeeDeleted(id);
        } else {
          await onEmployeeAddedOrRemoved();
        }
      } else {
        alert('Erro ao excluir colaborador.');
      }
    } catch (err) {
      console.error(err);
      alert('Erro de conexão ao excluir.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden">
        {/* HEADER DO MODAL COM LOGO GRUPO SBF */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#252B35] bg-[#11161D]">
          <div className="flex items-center gap-3">
            <img
              src="/logo-sbf.jpg"
              alt="Grupo SBF"
              className="w-10 h-10 rounded-xl object-cover border border-[#252B35]"
            />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                  {editingId ? 'Editar Colaborador e Função de Loja' : 'Gestão de Colaboradores Grupo SBF'}
                </h3>
                {editingId && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-[#E31B23]/15 text-[#E31B23] border border-[#E31B23]/30">
                    Modo Edição
                  </span>
                )}
              </div>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                Edite informações, funções na loja ou cadastre novos colaboradores na escala 5x2
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-[#9CA3AF] hover:text-[#F5F7FA] hover:bg-[#161D27] rounded-xl transition"
            title="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* TABS NAVEGAÇÃO */}
        <div className="flex items-center justify-between border-b border-[#252B35] bg-[#11161D] px-6">
          <div className="flex">
            <button
              type="button"
              onClick={() => {
                setActiveTab('form');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className={`flex items-center gap-2 py-3 px-4 text-xs font-medium border-b-2 transition ${
                activeTab === 'form'
                  ? 'border-[#E31B23] text-[#F5F7FA] font-semibold'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#F5F7FA]'
              }`}
            >
              {editingId ? (
                <>
                  <Pencil className="w-3.5 h-3.5" />
                  Editar Dados & Função
                </>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  Cadastrar Colaborador
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('list');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className={`flex items-center gap-2 py-3 px-4 text-xs font-medium border-b-2 transition ${
                activeTab === 'list'
                  ? 'border-[#E31B23] text-[#F5F7FA] font-semibold'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#F5F7FA]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Equipe da Loja ({employees.length})
            </button>
          </div>

          {editingId && activeTab === 'form' && (
            <button
              type="button"
              onClick={resetForm}
              className="text-[11px] font-medium text-[#9CA3AF] hover:text-[#00C781] flex items-center gap-1 transition"
            >
              <Plus className="w-3 h-3" />
              Novo Colaborador
            </button>
          )}
        </div>

        {/* FEEDBACK MENSAGENS */}
        {errorMessage && (
          <div className="mx-6 mt-4 p-3 rounded-xl text-xs font-medium bg-[#E31B23]/10 text-[#E31B23] border border-[#E31B23]/30 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
        {successMessage && (
          <div className="mx-6 mt-4 p-3 rounded-xl text-xs font-medium bg-[#00C781]/10 text-[#00C781] border border-[#00C781]/30 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* CONTEÚDO TAB: FORMULÁRIO DE CADASTRO / EDIÇÃO */}
        {activeTab === 'form' && (
          <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[580px] overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* NOME COMPLETO */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
                  Nome Completo <span className="text-[#E31B23]">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Amanda Nogueira"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition"
                />
              </div>

              {/* MATRÍCULA */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-[#E31B23]" />
                  Matrícula / ID <span className="text-[#E31B23]">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: MAT-105"
                  value={matricula}
                  onChange={(e) => setMatricula(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition uppercase font-mono"
                />
              </div>
            </div>

            {/* SELEÇÃO DE LOJA E SETOR */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {stores && stores.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[#E31B23]" />
                    Loja / Filial <span className="text-[#E31B23]">*</span>
                  </label>
                  <select
                    value={storeId}
                    disabled={!isSuperAdmin}
                    onChange={(e) => setStoreId(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition disabled:opacity-70 disabled:cursor-not-allowed"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id} className="bg-[#11161D] text-[#F5F7FA]">
                        {s.name} ({s.code}) - {s.brand}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* SETOR / DEPARTAMENTO DA LOJA */}
              {departments && departments.length > 0 && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#E31B23]" />
                    Setor / Departamento
                  </label>
                  <select
                    value={departmentId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setDepartmentId(nextId);
                      if (!editingId) {
                        const d = departments.find((dept) => dept.id === nextId);
                        if (d?.defaultEntryTime) setEntryTime(d.defaultEntryTime);
                        if (d?.defaultBreakTime) setBreakTime(d.defaultBreakTime);
                        if (d?.defaultExitTime) setExitTime(d.defaultExitTime);
                      }
                    }}
                    className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition"
                  >
                    {departments.map((dept) => (
                      <option key={dept.id} value={dept.id} className="bg-[#11161D] text-[#F5F7FA]">
                        {dept.name}{dept.leaderName ? ` (Líder: ${dept.leaderName})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* REGIME EXCLUSIVO 5x2 */}
            <div className="p-3.5 rounded-xl bg-[#00C781]/10 border border-[#00C781]/30 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#00C781]" />
                  Regime Exclusivo: Escala 5x2 (CLT)
                </div>
                <p className="text-[11px] text-[#9CA3AF] leading-tight">
                  5 dias trabalhados para 2 folgas semanais: 1 folga fixa + 1 folga a escolher pela empresa. Máx. 5 dias consecutivos.
                </p>
              </div>
              <span className="px-2 py-1 rounded text-[10px] font-semibold uppercase bg-[#00C781]/20 text-[#00C781] border border-[#00C781]/40 flex-shrink-0">
                5x2 Ativo
              </span>
            </div>

            {/* CARGO / FUNÇÃO NA LOJA */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-[#E31B23]" />
                Função na Loja / Cargo
              </label>
              <input
                type="text"
                placeholder="Ex: Vendedor(a), Operador(a) de Caixa, Líder de Loja..."
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition"
              />
            </div>

            {/* ATALHOS RÁPIDOS DE FUNÇÃO NA LOJA */}
            <div className="space-y-1.5 pt-1">
              <label className="text-[11px] font-medium text-[#9CA3AF]">
                Funções Frequentes na Loja (clique para preencher rápido):
              </label>
              <div className="flex flex-wrap gap-1.5">
                {STORE_ROLES_PRESETS.map((preset) => {
                  const isSelected = role === preset;
                  return (
                    <button
                      type="button"
                      key={preset}
                      onClick={() => setRole(preset)}
                      className={`text-[11px] px-2.5 py-1 rounded-lg border transition duration-150 ${
                        isSelected
                          ? 'bg-[#E31B23]/15 border-[#E31B23] text-[#E31B23] font-medium'
                          : 'bg-[#11161D] border-[#252B35] text-[#9CA3AF] hover:text-[#F5F7FA] hover:border-[#252B35]/80'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* LUGAR / POSTO NA LOJA DURANTE O DIA TRABALHADO */}
            <div className="space-y-2.5 p-3.5 rounded-xl bg-[#11161D] border border-[#38BDF8]/30">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Lugar / Setor de Atuação no Dia Trabalhado
                </label>
                {workSector && (
                  <button
                    type="button"
                    onClick={() => setWorkSector('')}
                    className="text-[10.5px] text-[#9CA3AF] hover:text-[#FF5252] transition"
                  >
                    Limpar
                  </button>
                )}
              </div>

              <input
                type="text"
                placeholder="Selecione abaixo ou digite o setor de atuação na loja..."
                value={workSector}
                onChange={(e) => setWorkSector(e.target.value)}
                className="w-full px-3.5 py-2 text-xs bg-[#0D1117] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#38BDF8]/50 rounded-xl focus:outline-none focus:border-[#38BDF8] transition"
              />

              <div className="flex flex-wrap gap-1.5">
                {STORE_WORK_SECTORS.map((sector) => {
                  const isSelected = workSector === sector;
                  return (
                    <button
                      type="button"
                      key={sector}
                      onClick={() => setWorkSector(isSelected ? '' : sector)}
                      className={`text-[11px] px-2.5 py-1.5 rounded-lg border transition duration-150 ${
                        isSelected
                          ? 'bg-[#38BDF8]/15 border-[#38BDF8] text-[#38BDF8] font-semibold'
                          : 'bg-[#0D1117] border-[#252B35] text-[#9CA3AF] hover:text-[#F5F7FA] hover:border-[#38BDF8]/40'
                      }`}
                    >
                      {sector}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* HORÁRIOS DE TRABALHO: ENTRADA, INTERVALO E SAÍDA (CLT) */}
            <div className="space-y-3 p-3.5 rounded-xl bg-[#11161D] border border-[#252B35]">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#FFC400]" />
                  Horário de Trabalho Contratual (CLT) <span className="text-[#E31B23]">*</span>
                </label>
                <span className="text-[10px] font-medium text-[#FFC400] bg-[#FFC400]/10 border border-[#FFC400]/30 px-2 py-0.5 rounded">
                  Portaria 671 CLT
                </span>
              </div>

              {/* TRÊS CAMPOS: ENTRADA, INTERVALO, SAÍDA */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#00C781] flex items-center gap-1">
                    <span>🟢 Entrada</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 10:00"
                    value={entryTime}
                    onChange={(e) => setEntryTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono font-medium bg-[#0D1117] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#00C781]/50 rounded-xl focus:outline-none focus:border-[#00C781] transition"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#FFC400] flex items-center gap-1">
                    <span>🟡 Intervalo (Alimentação)</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 13:00 - 14:00"
                    value={breakTime}
                    onChange={(e) => setBreakTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono font-medium bg-[#0D1117] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#FFC400]/50 rounded-xl focus:outline-none focus:border-[#FFC400] transition"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#1683FF] flex items-center gap-1">
                    <span>🔵 Saída</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 18:20"
                    value={exitTime}
                    onChange={(e) => setExitTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono font-medium bg-[#0D1117] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#1683FF]/50 rounded-xl focus:outline-none focus:border-[#1683FF] transition"
                  />
                </div>
              </div>

              {/* ATALHOS RÁPIDOS DE JORNADA */}
              <div className="space-y-1.5 pt-1">
                <span className="text-[10.5px] text-[#9CA3AF] block font-medium">
                  Atalhos de Turnos Prontos do Varejo:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {SHIFT_PRESETS.map((preset) => (
                    <button
                      type="button"
                      key={preset.label}
                      onClick={() => {
                        setEntryTime(preset.entry);
                        setBreakTime(preset.breakT);
                        setExitTime(preset.exit);
                      }}
                      className="text-left p-2.5 rounded-lg border border-[#252B35] bg-[#0D1117] hover:border-[#FFC400]/50 hover:bg-[#FFC400]/5 transition duration-150 text-[11px] group"
                    >
                      <div className="font-medium text-[#F5F7FA] group-hover:text-[#FFC400] flex items-center justify-between">
                        <span>{preset.label}</span>
                      </div>
                      <div className="text-[10px] text-[#9CA3AF] font-mono mt-0.5">
                        {preset.entry} • Int: {preset.breakT} • {preset.exit}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* PREVIEW DO HORÁRIO */}
              <div className="p-2.5 rounded-lg bg-[#0D1117] border border-[#252B35] flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-2 font-mono flex-wrap">
                  <span className="text-[#9CA3AF]">Horário Ativo:</span>
                  <span className="text-[#00C781] font-semibold">{entryTime || '--:--'}</span>
                  <span className="text-[#252B35]">•</span>
                  <span className="text-[#1683FF] font-semibold">{exitTime || '--:--'}</span>
                  <span className="text-[#252B35]">•</span>
                  <span className="text-[#FFC400]">Intervalo: {breakTime || '--:--'}</span>
                </div>
              </div>
            </div>

            {/* 1ª FOLGA SEMANAL — FOLGA FIXA */}
            <div className="space-y-1.5 pt-1">
              <label className="text-xs font-medium text-[#9CA3AF] flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#E31B23]" />
                  1ª Folga Semanal — Folga Fixa
                </span>
                <span className="text-[10.5px] text-[#FFC400] font-semibold">Dia Fixo do Colaborador</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {WEEKDAY_OPTIONS.map((opt) => {
                  const isSelected = preferredWeekdayOff === opt.value;
                  const isSunday = opt.value === 0;
                  return (
                    <button
                      type="button"
                      key={opt.value}
                      onClick={() => {
                        setPreferredWeekdayOff(opt.value);
                        setApplyToMonthSchedule(true);
                        if (secondPreferredWeekdayOff === opt.value) {
                          setSecondPreferredWeekdayOff(null);
                        }
                      }}
                      className={`py-2 px-1.5 rounded-xl text-xs font-medium border transition duration-150 text-center ${
                        isSelected
                          ? isSunday
                            ? 'border-[#FFC400] bg-[#FFC400]/15 text-[#FFC400]'
                            : 'border-[#E31B23] bg-[#E31B23]/15 text-[#F5F7FA]'
                          : 'border-[#252B35] bg-[#11161D] text-[#9CA3AF] hover:text-[#F5F7FA] hover:border-[#252B35]/80'
                      }`}
                    >
                      {isSunday ? 'Domingo' : opt.label.split('-')[0]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2ª FOLGA SEMANAL — A ESCOLHER PELA EMPRESA (REGIME 5x2) */}
            <div className="space-y-2.5 pt-1 p-3.5 rounded-xl bg-[#00C781]/5 border border-[#00C781]/30">
              <label className="text-xs font-medium text-[#00C781] flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#00C781]" />
                  2ª Folga Semanal — A Escolher pela Empresa
                </span>
                <span className="text-[10px] text-[#00C781] font-semibold">Definição da Empresa</span>
              </label>

              {/* OPÇÃO PADRÃO: EMPRESA ESCOLHE AUTOMATICAMENTE CONFORME COBERTURA */}
              <button
                type="button"
                onClick={() => {
                  setSecondPreferredWeekdayOff(null);
                  setApplyToMonthSchedule(true);
                }}
                className={`w-full py-2.5 px-3 rounded-xl text-xs font-semibold border transition duration-150 flex items-center justify-between ${
                  secondPreferredWeekdayOff === null
                    ? 'border-[#00C781] bg-[#00C781]/15 text-[#00C781]'
                    : 'border-[#252B35] bg-[#11161D] text-[#9CA3AF] hover:text-[#F5F7FA] hover:border-[#00C781]/40'
                }`}
              >
                <span>A escolher pela empresa (Automática por cobertura da loja)</span>
                {secondPreferredWeekdayOff === null && (
                  <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-[#00C781]/20 text-[#00C781] border border-[#00C781]/40">
                    Padrão 5x2
                  </span>
                )}
              </button>

              <div className="space-y-1.5">
                <span className="text-[10.5px] text-[#9CA3AF] block">
                  Ou definir dia específico escolhido pela empresa (opcional):
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                  {WEEKDAY_OPTIONS.map((opt) => {
                    const isSelected = secondPreferredWeekdayOff === opt.value;
                    const isSameAsFirst = preferredWeekdayOff === opt.value;
                    const isSunday = opt.value === 0;
                    return (
                      <button
                        type="button"
                        key={opt.value}
                        disabled={isSameAsFirst}
                        onClick={() => {
                          setSecondPreferredWeekdayOff(opt.value);
                          setApplyToMonthSchedule(true);
                        }}
                        className={`py-2 px-1.5 rounded-xl text-xs font-medium border transition duration-150 text-center ${
                          isSameAsFirst
                            ? 'opacity-30 cursor-not-allowed border-[#252B35] bg-[#0D1117] text-[#9CA3AF]'
                            : isSelected
                            ? 'border-[#00C781] bg-[#00C781]/15 text-[#00C781]'
                            : 'border-[#252B35] bg-[#11161D] text-[#9CA3AF] hover:text-[#F5F7FA] hover:border-[#00C781]/40'
                        }`}
                      >
                        {isSunday ? 'Domingo' : opt.label.split('-')[0]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="text-[10.5px] text-[#00C781]/80 mt-1">
                Na escala 5x2, o colaborador mantém sua 1ª folga fixa e a 2ª folga é definida pela empresa conforme a demanda diária da loja (e também pode ser ajustada semana a semana direto na grade).
              </p>
            </div>

            {editingId && (
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#00C781]/10 border border-[#00C781]/35 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={applyToMonthSchedule}
                  onChange={(e) => setApplyToMonthSchedule(e.target.checked)}
                  className="w-4 h-4 accent-[#00C781] rounded cursor-pointer"
                />
                <div className="text-xs">
                  <span className="font-semibold text-[#F5F7FA] block">
                    Aplicar automaticamente na escala do mês
                    {month && year ? ` (${MONTH_NAMES_PT[month - 1]}/${year})` : ''}
                  </span>
                  <span className="text-[11px] text-[#9CA3AF]">
                    Ao salvar, atualiza imediatamente todas as folgas 5x2 deste colaborador no mês selecionado.
                  </span>
                </div>
              </label>
            )}

            <div className="text-[11px] text-[#9CA3AF] block">
              <span>
                O sistema garante 1 folga fixa + 1 folga escolhida pela empresa por semana, máximo de 5 dias contínuos, rotação legal de domingos e loja aberta todos os dias (exceto Natal e Ano Novo).
              </span>
            </div>

            {/* BOTÕES DE AÇÃO */}
            <div className="flex items-center justify-between pt-4 border-t border-[#252B35]">
              {editingId ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-[#9CA3AF] hover:text-[#F5F7FA] underline transition"
                >
                  Cancelar Edição
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA] transition"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex items-center gap-2 px-5 py-2.5 bg-[#E31B23] hover:bg-[#B91C1C] text-white text-xs font-medium rounded-xl transition duration-150 disabled:opacity-50"
                >
                  {editingId ? <Pencil className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                  {isSubmitting
                    ? 'Salvando...'
                    : editingId
                    ? 'Salvar Alterações do Colaborador'
                    : 'Cadastrar Colaborador'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* CONTEÚDO TAB: LISTA DE COLABORADORES */}
        {activeTab === 'list' && (
          <div className="p-6 max-h-[420px] overflow-y-auto space-y-2.5">
            {employees.length === 0 ? (
              <p className="text-center py-10 text-xs text-[#9CA3AF] italic">
                Nenhum colaborador cadastrado ainda.
              </p>
            ) : (
              employees.map((emp) => (
                <div
                  key={emp.id}
                  className="flex items-center justify-between p-3.5 rounded-xl bg-[#11161D] border border-[#252B35] hover:border-[#252B35]/80 transition duration-150"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#E31B23]/10 text-[#E31B23] border border-[#E31B23]/30 flex items-center justify-center font-mono font-semibold text-xs">
                      {emp.name.charAt(0)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[#F5F7FA]">{emp.name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold uppercase tracking-wider bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/30">
                          5x2
                        </span>
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] flex items-center gap-2 mt-0.5 flex-wrap">
                        <span className="font-mono text-[#E31B23] font-medium">{emp.matricula}</span>
                        {emp.role && (
                          <>
                            <span className="text-[#252B35]">•</span>
                            <span className="text-[#9CA3AF] font-normal">{emp.role}</span>
                          </>
                        )}
                        {emp.workSector && (
                          <>
                            <span className="text-[#252B35]">•</span>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#38BDF8]/10 text-[#38BDF8] border border-[#38BDF8]/30 text-[10px] font-medium">
                              <MapPin className="w-2.5 h-2.5" />
                              {emp.workSector}
                            </span>
                          </>
                        )}
                        {emp.storeName && (
                          <>
                            <span className="text-[#252B35]">•</span>
                            <span className="text-[#9CA3AF]">{emp.storeName}</span>
                          </>
                        )}
                      </div>
                      <div className="text-[10.5px] text-[#9CA3AF] flex items-center gap-1.5 mt-1 font-mono flex-wrap">
                        <Clock className="w-3 h-3 text-[#FFC400]" />
                        <span className="text-[#00C781] font-medium">{emp.entryTime || '08:00'}</span>
                        <span className="text-[#252B35]">•</span>
                        <span className="text-[#1683FF] font-medium">{emp.exitTime || '17:48'}</span>
                        <span className="text-[#252B35]">•</span>
                        <span className="text-[#9CA3AF]">Int: {emp.breakTime || '12:00 - 13:00'}</span>
                        <span className="text-[#252B35]">•</span>
                        <span className="text-[#FFC400]">
                          Fixa: {(WEEKDAY_OPTIONS.find((w) => w.value === (emp.preferredWeekdayOff ?? 0))?.label || 'Domingo').split('-')[0]}
                        </span>
                        <span className="text-[#252B35]">•</span>
                        <span className="text-[#00C781]">
                          2ª:{' '}
                          {emp.secondPreferredWeekdayOff !== null && emp.secondPreferredWeekdayOff !== undefined
                            ? `${(WEEKDAY_OPTIONS.find((w) => w.value === emp.secondPreferredWeekdayOff)?.label || '').split('-')[0]} (Empresa)`
                            : 'Empresa'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(emp)}
                      className="p-2 text-[#9CA3AF] hover:text-[#00C781] hover:bg-[#161D27] rounded-lg transition"
                      title="Editar Colaborador e Função"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(emp.id, emp.name)}
                      className="p-2 text-[#9CA3AF] hover:text-[#E31B23] hover:bg-[#E31B23]/10 rounded-lg transition"
                      title="Excluir Colaborador"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
