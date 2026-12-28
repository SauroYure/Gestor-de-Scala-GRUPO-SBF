'use client';

import React, { useEffect, useState } from 'react';
import { DepartmentInfo, EmployeeInfo } from '@/lib/types';
import { authFetch } from '@/lib/apiClient';
import { appendLocalAuditLog } from '@/lib/localShiftStore';
import {
  X,
  Layers,
  Plus,
  Save,
  Users,
  Clock,
  UserCheck,
  CheckCircle2,
  AlertCircle,
  Pencil
} from 'lucide-react';

interface TeamManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeId: string;
  storeName?: string;
  departments: DepartmentInfo[];
  allStoreEmployees: EmployeeInfo[];
  initialDepartmentId?: string;
  onUpdated: (
    selectDeptId?: string,
    savedDept?: DepartmentInfo,
    updatedEmployees?: EmployeeInfo[]
  ) => Promise<void> | void;
}

export default function TeamManagerModal({
  isOpen,
  onClose,
  storeId,
  storeName,
  departments,
  allStoreEmployees,
  initialDepartmentId,
  onUpdated
}: TeamManagerModalProps) {
  const [activeTab, setActiveTab] = useState<'manage' | 'create'>('manage');
  const [editingDeptId, setEditingDeptId] = useState<string>('');

  // Campos edição de time
  const [editName, setEditName] = useState('');
  const [editLeader, setEditLeader] = useState('');
  const [editEntry, setEditEntry] = useState('');
  const [editBreak, setEditBreak] = useState('');
  const [editExit, setEditExit] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [applyHoursToMembers, setApplyHoursToMembers] = useState(false);

  // Campos novo time
  const [newName, setNewName] = useState('');
  const [newLeader, setNewLeader] = useState('');
  const [newEntry, setNewEntry] = useState('10:00');
  const [newBreak, setNewBreak] = useState('14:00 - 15:00');
  const [newExit, setNewExit] = useState('19:48');

  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadDeptIntoForm = (dept: DepartmentInfo) => {
    setEditingDeptId(dept.id);
    setEditName(dept.name);
    setEditLeader(dept.leaderName || '');
    setEditEntry(dept.defaultEntryTime || '10:00');
    setEditBreak(dept.defaultBreakTime || '14:00 - 15:00');
    setEditExit(dept.defaultExitTime || '19:48');
    setSelectedMemberIds(
      allStoreEmployees.filter((e) => e.departmentId === dept.id).map((e) => e.id)
    );
    setApplyHoursToMembers(false);
    setFeedback(null);
  };

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    setActiveTab('manage');
    const target =
      departments.find((d) => d.id === initialDepartmentId) ||
      departments.find((d) => d.name.toLowerCase() === 'calçados') ||
      departments[0];
    if (target) {
      loadDeptIntoForm(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialDepartmentId, departments.length]);

  if (!isOpen) return null;

  const toggleMember = (empId: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDeptId || !editName.trim()) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/departments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingDeptId,
          storeId,
          name: editName.trim(),
          leaderName: editLeader.trim() || null,
          defaultEntryTime: editEntry.trim() || null,
          defaultBreakTime: editBreak.trim() || null,
          defaultExitTime: editExit.trim() || null,
          memberIds: selectedMemberIds,
          applyHoursToMembers
        })
      });
      const data = await res.json();
      if (res.ok) {
        if (data.auditLog) appendLocalAuditLog(data.auditLog);
        const savedDept: DepartmentInfo = data.department;
        const memberSet = new Set(selectedMemberIds);
        const fallbackDept = departments.find((d) => d.id !== savedDept.id);
        const mergedUpdatedEmps: EmployeeInfo[] = allStoreEmployees.map((emp) => {
          if (memberSet.has(emp.id)) {
            return {
              ...emp,
              departmentId: savedDept.id,
              departmentName: savedDept.name,
              entryTime: applyHoursToMembers && savedDept.defaultEntryTime ? savedDept.defaultEntryTime : emp.entryTime,
              breakTime: applyHoursToMembers && savedDept.defaultBreakTime ? savedDept.defaultBreakTime : emp.breakTime,
              exitTime: applyHoursToMembers && savedDept.defaultExitTime ? savedDept.defaultExitTime : emp.exitTime
            };
          }
          if (emp.departmentId === savedDept.id && fallbackDept) {
            return {
              ...emp,
              departmentId: fallbackDept.id,
              departmentName: fallbackDept.name
            };
          }
          return emp;
        });

        const serverEmps: EmployeeInfo[] | undefined =
          Array.isArray(data.updatedEmployees) && data.updatedEmployees.length > 0
            ? data.updatedEmployees
            : undefined;
        setFeedback({
          type: 'success',
          text: `Time "${savedDept.name}" salvo com ${selectedMemberIds.length} colaborador(es)!`
        });
        await onUpdated(savedDept.id, savedDept, serverEmps || mergedUpdatedEmps);
      } else {
        setFeedback({ type: 'error', text: data.error || 'Erro ao salvar time.' });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Erro de conexão ao salvar o time.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setFeedback({ type: 'error', text: 'Informe o nome do novo time.' });
      return;
    }
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/departments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storeId,
          name: newName.trim(),
          leaderName: newLeader.trim() || null,
          defaultEntryTime: newEntry.trim() || null,
          defaultBreakTime: newBreak.trim() || null,
          defaultExitTime: newExit.trim() || null
        })
      });
      const data = await res.json();
      if (res.ok && data.department) {
        if (data.auditLog) appendLocalAuditLog(data.auditLog);
        setFeedback({
          type: 'success',
          text: `Time "${data.department.name}" criado com sucesso! Agora você pode vincular colaboradores a ele.`
        });
        setNewName('');
        setNewLeader('');
        await onUpdated(data.department.id, data.department);
        setActiveTab('manage');
        loadDeptIntoForm(data.department);
      } else {
        setFeedback({ type: 'error', text: data.error || 'Erro ao criar time.' });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Erro de conexão ao criar time.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#252B35] bg-[#11161D]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFC400]/15 text-[#FFC400] border border-[#FFC400]/30 flex items-center justify-center">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                Times de Escala & Lideranças
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                {storeName || 'Filial ativa'} • Separe escalas por time (ex.: Calçados), defina liderança e horários próprios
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

        {/* Tabs */}
        <div className="flex border-b border-[#252B35] bg-[#11161D] px-6">
          <button
            type="button"
            onClick={() => {
              setActiveTab('manage');
              setFeedback(null);
            }}
            className={`py-3 px-4 text-xs font-medium border-b-2 transition flex items-center gap-2 ${
              activeTab === 'manage'
                ? 'border-[#FFC400] text-[#F5F7FA] font-semibold'
                : 'border-transparent text-[#9CA3AF] hover:text-[#F5F7FA]'
            }`}
          >
            <Pencil className="w-3.5 h-3.5" />
            Configurar Time & Integrantes ({departments.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('create');
              setFeedback(null);
            }}
            className={`py-3 px-4 text-xs font-medium border-b-2 transition flex items-center gap-2 ${
              activeTab === 'create'
                ? 'border-[#FFC400] text-[#F5F7FA] font-semibold'
                : 'border-transparent text-[#9CA3AF] hover:text-[#F5F7FA]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Criar Novo Time
          </button>
        </div>

        {feedback && (
          <div
            className={`mx-6 mt-4 p-3 rounded-xl text-xs font-medium border flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-[#00C781]/10 text-[#00C781] border-[#00C781]/30'
                : 'bg-[#E31B23]/10 text-[#FF5252] border-[#E31B23]/30'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Tab 1: Gerenciar Time */}
        {activeTab === 'manage' && (
          <form onSubmit={handleSaveEdit} className="p-6 space-y-4 max-h-[580px] overflow-y-auto">
            {/* Seletor rápido de times */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Selecione o Time para Configurar:
              </label>
              <div className="flex flex-wrap gap-2">
                {departments.map((d) => {
                  const isSelected = d.id === editingDeptId;
                  const count = allStoreEmployees.filter((e) => e.departmentId === d.id).length;
                  return (
                    <button
                      type="button"
                      key={d.id}
                      onClick={() => loadDeptIntoForm(d)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-[#FFC400]/15 text-[#FFC400] border-[#FFC400]'
                          : 'bg-[#11161D] text-[#9CA3AF] hover:text-[#F5F7FA] border-[#252B35]'
                      }`}
                    >
                      <span>{d.name}</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/30">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Nome e Liderança */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF]">Nome do Time / Setor</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl focus:outline-none focus:border-[#FFC400]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#00C781]" />
                  Liderança / Responsável do Time
                </label>
                <input
                  type="text"
                  placeholder="Ex: Nome do Líder de Calçados"
                  value={editLeader}
                  onChange={(e) => setEditLeader(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] rounded-xl focus:outline-none focus:border-[#00C781]"
                />
              </div>
            </div>

            {/* Horário Padrão do Time */}
            <div className="p-3.5 rounded-xl bg-[#11161D] border border-[#252B35] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#FFC400]" />
                  Horário Padrão do Time ({editName || 'Setor'})
                </span>
                <span className="text-[10px] text-[#9CA3AF]">Regime 5x2</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10.5px] text-[#00C781]">Entrada</label>
                  <input
                    type="text"
                    placeholder="10:00"
                    value={editEntry}
                    onChange={(e) => setEditEntry(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#0D1117] text-[#F5F7FA] border border-[#252B35] rounded-lg focus:outline-none focus:border-[#00C781]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10.5px] text-[#FFC400]">Intervalo</label>
                  <input
                    type="text"
                    placeholder="14:00 - 15:00"
                    value={editBreak}
                    onChange={(e) => setEditBreak(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#0D1117] text-[#F5F7FA] border border-[#252B35] rounded-lg focus:outline-none focus:border-[#FFC400]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10.5px] text-[#1683FF]">Saída</label>
                  <input
                    type="text"
                    placeholder="19:48"
                    value={editExit}
                    onChange={(e) => setEditExit(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#0D1117] text-[#F5F7FA] border border-[#252B35] rounded-lg focus:outline-none focus:border-[#1683FF]"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 pt-1 text-[11px] text-[#9CA3AF] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={applyHoursToMembers}
                  onChange={(e) => setApplyHoursToMembers(e.target.checked)}
                  className="rounded border-[#252B35] bg-[#0D1117] accent-[#FFC400]"
                />
                <span>Aplicar este horário padrão a todos os colaboradores marcados abaixo</span>
              </label>
            </div>

            {/* Seleção de Integrantes do Time */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#E31B23]" />
                  Integrantes do Time "{editName}" ({selectedMemberIds.length} selecionados)
                </label>
                <span className="text-[10.5px] text-[#9CA3AF]">Marque quem pertence a este time</span>
              </div>
              <div className="max-h-48 overflow-y-auto rounded-xl border border-[#252B35] bg-[#050608] divide-y divide-[#252B35]/60">
                {allStoreEmployees.length === 0 ? (
                  <p className="p-4 text-center text-xs text-[#9CA3AF] italic">
                    Nenhum colaborador cadastrado nesta loja.
                  </p>
                ) : (
                  allStoreEmployees.map((emp) => {
                    const checked = selectedMemberIds.includes(emp.id);
                    const currentTeam = departments.find((d) => d.id === emp.departmentId)?.name || 'Geral';
                    return (
                      <label
                        key={emp.id}
                        className={`flex items-center justify-between px-3.5 py-2.5 text-xs cursor-pointer transition ${
                          checked ? 'bg-[#FFC400]/10' : 'hover:bg-[#11161D]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMember(emp.id)}
                            className="accent-[#FFC400] w-4 h-4"
                          />
                          <div className="truncate">
                            <span className="font-semibold text-[#F5F7FA]">{emp.name}</span>
                            <span className="text-[10.5px] text-[#9CA3AF] ml-2">
                              {emp.role || 'Colaborador'} • {emp.entryTime || '08:00'}–{emp.exitTime || '17:48'}
                            </span>
                          </div>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-[#11161D] border border-[#252B35] text-[#9CA3AF] flex-shrink-0 ml-2">
                          {currentTeam}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#252B35]">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA]"
              >
                Fechar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex items-center gap-2 px-5 py-2.5 bg-[#FFC400] hover:bg-[#E5B000] text-[#050608] text-xs font-bold rounded-xl transition disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {isSaving ? 'Salvando...' : 'Salvar Time & Integrantes'}
              </button>
            </div>
          </form>
        )}

        {/* Tab 2: Criar Novo Time */}
        {activeTab === 'create' && (
          <form onSubmit={handleCreateTeam} className="p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF]">
                  Nome do Novo Time <span className="text-[#E31B23]">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Calçados, Vestuário, OMS, Acessórios..."
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] rounded-xl focus:outline-none focus:border-[#FFC400]"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF]">
                  Liderança / Supervisor do Time
                </label>
                <input
                  type="text"
                  placeholder="Ex: Nome do Líder"
                  value={newLeader}
                  onChange={(e) => setNewLeader(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] rounded-xl focus:outline-none focus:border-[#00C781]"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-[#00C781]">Entrada Padrão</label>
                <input
                  type="text"
                  value={newEntry}
                  onChange={(e) => setNewEntry(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[#FFC400]">Intervalo Padrão</label>
                <input
                  type="text"
                  value={newBreak}
                  onChange={(e) => setNewBreak(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[#1683FF]">Saída Padrão</label>
                <input
                  type="text"
                  value={newExit}
                  onChange={(e) => setNewExit(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#252B35]">
              <button
                type="button"
                onClick={() => setActiveTab('manage')}
                className="px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA]"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="flex items-center gap-2 px-5 py-2.5 bg-[#FFC400] hover:bg-[#E5B000] text-[#050608] text-xs font-bold rounded-xl transition disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {isSaving ? 'Criando...' : 'Criar Time de Escala'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

