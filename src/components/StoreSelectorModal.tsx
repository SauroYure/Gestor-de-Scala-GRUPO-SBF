'use client';

import React, { useState } from 'react';
import { DepartmentInfo, StoreInfo } from '@/lib/types';
import { authFetch } from '@/lib/apiClient';
import { appendLocalAuditLog } from '@/lib/localShiftStore';
import {
  Building2,
  Plus,
  X,
  CheckCircle2,
  MapPin,
  Users,
  ArrowRight,
  AlertCircle,
  Trash2,
  Pencil,
  Save
} from 'lucide-react';

const MASTER_ADMIN_EMAIL = 'sauro@gruposbf.com.br';

interface StoreSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  stores: StoreInfo[];
  selectedStoreId: string;
  currentUserEmail?: string;
  onSelectStore: (storeId: string) => void;
  onStoreCreated: (store?: StoreInfo, departments?: DepartmentInfo[]) => Promise<void> | void;
  onStoreUpdated?: (store: StoreInfo) => Promise<void> | void;
  onStoreDeleted?: (deletedStoreId: string) => Promise<void> | void;
}

const BRANDS = ['Centauro', 'Nike', 'Adidas', 'Fisia', 'Grupo SBF'] as const;

export default function StoreSelectorModal({
  isOpen,
  onClose,
  stores,
  selectedStoreId,
  currentUserEmail,
  onSelectStore,
  onStoreCreated,
  onStoreUpdated,
  onStoreDeleted
}: StoreSelectorModalProps) {
  const [activeTab, setActiveTab] = useState<'list' | 'create'>('list');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [brand, setBrand] = useState<'Centauro' | 'Nike' | 'Adidas' | 'Fisia' | 'Grupo SBF'>('Centauro');
  const [city, setCity] = useState('');
  const [accessEmail, setAccessEmail] = useState('');
  const [accessPassword, setAccessPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edição inline de loja
  const [editingStoreId, setEditingStoreId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editBrand, setEditBrand] = useState<'Centauro' | 'Nike' | 'Adidas' | 'Fisia' | 'Grupo SBF'>('Centauro');
  const [editCity, setEditCity] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Exclusão de loja
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingStoreId, setDeletingStoreId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const canManageStores =
    Boolean(currentUserEmail) &&
    currentUserEmail!.trim().toLowerCase() === MASTER_ADMIN_EMAIL;

  if (!isOpen) return null;

  const handleStartEditStore = (store: StoreInfo) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setConfirmDeleteId(null);
    if (editingStoreId === store.id) {
      setEditingStoreId(null);
      return;
    }
    setEditingStoreId(store.id);
    setEditCode(store.code);
    setEditName(store.name);
    setEditBrand(store.brand || 'Centauro');
    setEditCity(store.city || '');
  };

  const handleSaveEditStore = async (e: React.FormEvent, storeId: string) => {
    e.preventDefault();
    if (!canManageStores) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!editCode.trim() || !editName.trim()) {
      setErrorMsg('Preencha o Código e o Nome da loja.');
      return;
    }

    setIsSavingEdit(true);
    try {
      const res = await authFetch('/api/stores', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: storeId,
          code: editCode.trim().toUpperCase(),
          name: editName.trim(),
          brand: editBrand,
          city: editCity.trim() || 'São Paulo - SP'
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.store) {
        if (data.auditLog) appendLocalAuditLog(data.auditLog);
        setEditingStoreId(null);
        setSuccessMsg(`Informações da loja "${data.store.name}" (${data.store.code}) atualizadas com sucesso!`);
        if (onStoreUpdated) {
          await onStoreUpdated(data.store);
        }
      } else {
        setErrorMsg(data.error || 'Não foi possível atualizar as informações da loja.');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Erro de conexão ao salvar alterações da loja.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmDeleteStore = async (store: StoreInfo) => {
    if (!canManageStores) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setDeletingStoreId(store.id);

    try {
      const res = await authFetch(`/api/stores?id=${encodeURIComponent(store.id)}`, {
        method: 'DELETE'
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.auditLog) appendLocalAuditLog(data.auditLog);
        setConfirmDeleteId(null);
        setSuccessMsg(`Loja "${store.name}" (${store.code}) excluída permanentemente.`);
        if (onStoreDeleted) {
          await onStoreDeleted(store.id);
        }
      } else {
        setErrorMsg(data.error || 'Não foi possível excluir a loja.');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Erro de conexão ao excluir a loja.');
    } finally {
      setDeletingStoreId(null);
    }
  };

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!code.trim() || !name.trim()) {
      setErrorMsg('Preencha o Código e Nome da Filial.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authFetch('/api/stores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          brand,
          city: city.trim() || 'São Paulo - SP',
          accessEmail: accessEmail.trim() || undefined,
          accessPassword: accessPassword.trim() || undefined
        })
      });

      const data = await res.json();
      if (res.ok) {
        if (data.auditLog) appendLocalAuditLog(data.auditLog);
        const accountEmail = data.storeAccount?.email || `${data.store.code.toLowerCase()}@gruposbf.com.br`;
        const usedPass = accessPassword.trim() || 'sbf@2026';
        const cloudInfo = data.cloudSaved
          ? ' Salva permanentemente no banco da Vercel!'
          : ' (Conecte um banco na aba Storage da Vercel para manter salvo após reinícios do servidor.)';
        setSuccessMsg(
          `Filial "${data.store.name}" cadastrada com 5 times padrão! Acesso: ${accountEmail} (senha: ${usedPass}).${cloudInfo}`
        );
        setCode('');
        setName('');
        setCity('');
        setAccessEmail('');
        setAccessPassword('');
        await onStoreCreated(data.store, data.departments);
        onSelectStore(data.store.id);
        setTimeout(() => {
          setActiveTab('list');
          setSuccessMsg(null);
        }, 2500);
      } else {
        setErrorMsg(data.error || 'Erro ao cadastrar filial.');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Erro de conexão ao salvar filial.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden">
        {/* HEADER */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#252B35] bg-[#11161D]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E31B23]/10 text-[#E31B23] border border-[#E31B23]/30 flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                Lojas & Filiais — Grupo SBF
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                Selecione a loja para visualizar escalas ou cadastre uma nova unidade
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

        {/* TABS */}
        <div className="flex border-b border-[#252B35] bg-[#11161D] px-6">
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`py-3 px-4 text-xs font-medium border-b-2 transition flex items-center gap-2 ${
              activeTab === 'list'
                ? 'border-[#E31B23] text-[#F5F7FA] font-semibold'
                : 'border-transparent text-[#9CA3AF] hover:text-[#F5F7FA]'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Lojas Cadastradas ({stores.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('create')}
            className={`py-3 px-4 text-xs font-medium border-b-2 transition flex items-center gap-2 ${
              activeTab === 'create'
                ? 'border-[#E31B23] text-[#F5F7FA] font-semibold'
                : 'border-transparent text-[#9CA3AF] hover:text-[#F5F7FA]'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Nova Filial / Loja
          </button>
        </div>

        {/* MENSAGENS FEEDBACK */}
        {errorMsg && (
          <div className="mx-6 mt-4 p-3 rounded-xl text-xs font-medium bg-[#E31B23]/10 text-[#E31B23] border border-[#E31B23]/30 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="mx-6 mt-4 p-3 rounded-xl text-xs font-medium bg-[#00C781]/10 text-[#00C781] border border-[#00C781]/30 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* TAB 1: LISTAGEM E SELEÇÃO */}
        {activeTab === 'list' && (
          <div className="p-6 space-y-3 max-h-[420px] overflow-y-auto">
            {stores.map((s) => {
              const isSelected = selectedStoreId === s.id;
              const isNike = s.brand === 'Nike';
              const isAdidas = s.brand === 'Adidas';
              const isCentauro = s.brand === 'Centauro';
              const isEditingThis = editingStoreId === s.id;
              const isConfirming = confirmDeleteId === s.id;
              const isDeletingThis = deletingStoreId === s.id;

              return (
                <div
                  key={s.id}
                  className={`rounded-xl border transition-all duration-150 overflow-hidden ${
                    isEditingThis
                      ? 'bg-[#38BDF8]/5 border-[#38BDF8]'
                      : isConfirming
                      ? 'bg-[#E31B23]/10 border-[#E31B23]'
                      : isSelected
                      ? 'bg-[#E31B23]/10 border-[#E31B23]'
                      : 'bg-[#11161D] border-[#252B35] hover:border-[#252B35]/90 hover:bg-[#161D27]'
                  }`}
                >
                  <div
                    onClick={() => {
                      if (isEditingThis || isConfirming || isDeletingThis) return;
                      onSelectStore(s.id);
                      onClose();
                    }}
                    className="p-4 cursor-pointer flex items-center justify-between gap-3 group"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[#F5F7FA] truncate">
                          {s.name}
                        </span>
                        <span
                          className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded border ${
                            isNike
                              ? 'bg-[#FF5500]/15 text-[#FF7700] border-[#FF5500]/30'
                              : isAdidas
                              ? 'bg-[#1683FF]/15 text-[#60A5FA] border-[#1683FF]/35'
                              : isCentauro
                              ? 'bg-[#E31B23]/15 text-[#E31B23] border-[#E31B23]/30'
                              : 'bg-[#00C781]/15 text-[#00C781] border-[#00C781]/30'
                          }`}
                        >
                          {s.brand}
                        </span>
                      </div>

                      <div className="flex items-center gap-4 flex-wrap text-xs text-[#9CA3AF]">
                        <span className="font-mono text-[11px] text-[#E31B23] font-medium">
                          {s.code}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#9CA3AF]" />
                          {s.city}
                        </span>
                        {s.employeesCount !== undefined && (
                          <span className="flex items-center gap-1 font-mono">
                            <Users className="w-3.5 h-3.5 text-[#00C781]" />
                            {s.employeesCount} {s.employeesCount === 1 ? 'colaborador' : 'colaboradores'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      {isSelected ? (
                        <span className="flex items-center gap-1.5 text-xs font-medium text-[#00C781] bg-[#00C781]/10 px-2.5 py-1 rounded-lg border border-[#00C781]/30">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Ativa
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="opacity-0 group-hover:opacity-100 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-[#E31B23] hover:bg-[#B91C1C] transition duration-150 flex items-center gap-1"
                        >
                          Selecionar
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}

                      {canManageStores && (
                        <button
                          type="button"
                          disabled={Boolean(deletingStoreId) || isSavingEdit}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleStartEditStore(s);
                          }}
                          className={`p-2 rounded-lg border transition ${
                            isEditingThis
                              ? 'bg-[#38BDF8] text-[#050608] border-[#38BDF8]'
                              : 'bg-[#0D1117] text-[#9CA3AF] border-[#252B35] hover:text-[#38BDF8] hover:border-[#38BDF8]/60 hover:bg-[#38BDF8]/10'
                          }`}
                          title={`Editar informações da loja ${s.code}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {canManageStores && stores.length > 1 && (
                        <button
                          type="button"
                          disabled={Boolean(deletingStoreId) || isSavingEdit}
                          onClick={(e) => {
                            e.stopPropagation();
                            setErrorMsg(null);
                            setSuccessMsg(null);
                            setEditingStoreId(null);
                            setConfirmDeleteId(isConfirming ? null : s.id);
                          }}
                          className={`p-2 rounded-lg border transition ${
                            isConfirming
                              ? 'bg-[#E31B23] text-white border-[#E31B23]'
                              : 'bg-[#0D1117] text-[#9CA3AF] border-[#252B35] hover:text-[#FF5252] hover:border-[#E31B23]/60 hover:bg-[#E31B23]/10'
                          }`}
                          title={`Excluir loja ${s.code} (Exclusivo Sauro@gruposbf.com.br)`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* FORMULÁRIO INLINE DE EDIÇÃO DA LOJA */}
                  {canManageStores && isEditingThis && (
                    <form
                      onClick={(e) => e.stopPropagation()}
                      onSubmit={(e) => handleSaveEditStore(e, s.id)}
                      className="px-4 py-3.5 bg-[#0B121B] border-t border-[#38BDF8]/35 space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-[#9CA3AF]">
                            Código da Loja <span className="text-[#E31B23]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={editCode}
                            onChange={(e) => setEditCode(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs font-mono uppercase bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-lg focus:outline-none focus:border-[#38BDF8]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-[#9CA3AF]">
                            Bandeira / Marca
                          </label>
                          <select
                            value={editBrand}
                            onChange={(e) => setEditBrand(e.target.value as any)}
                            className="w-full px-3 py-1.5 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-lg focus:outline-none focus:border-[#38BDF8]"
                          >
                            {BRANDS.map((b) => (
                              <option key={b} value={b} className="bg-[#11161D]">
                                {b}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-[#9CA3AF]">
                            Nome da Loja / Shopping <span className="text-[#E31B23]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-lg focus:outline-none focus:border-[#38BDF8]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-[#9CA3AF]">
                            Cidade e Estado (UF)
                          </label>
                          <input
                            type="text"
                            value={editCity}
                            onChange={(e) => setEditCity(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-lg focus:outline-none focus:border-[#38BDF8]"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isSavingEdit}
                          onClick={() => setEditingStoreId(null)}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#9CA3AF] bg-[#11161D] border border-[#252B35] hover:text-white transition"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={isSavingEdit}
                          className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-[#050608] bg-[#38BDF8] hover:bg-[#7DD3FC] transition disabled:opacity-50 flex items-center gap-1.5"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {isSavingEdit ? 'Salvando...' : 'Salvar Alterações'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* CONFIRMAÇÃO SEGURA DE EXCLUSÃO (EXCLUSIVO Sauro@gruposbf.com.br) */}
                  {canManageStores && isConfirming && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="px-4 py-3 bg-[#1A0D10] border-t border-[#E31B23]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="text-xs text-[#FCA5A5]">
                        Excluir definitivamente <strong className="text-white">{s.name} ({s.code})</strong> e todos os seus times, colaboradores, escalas e acesso?
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          type="button"
                          disabled={isDeletingThis}
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#D1D5DB] bg-[#11161D] border border-[#252B35] hover:text-white transition"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingThis}
                          onClick={() => handleConfirmDeleteStore(s)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#E31B23] hover:bg-[#B91C1C] transition disabled:opacity-50 flex items-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {isDeletingThis ? 'Excluindo...' : 'Confirmar Exclusão'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 2: CADASTRAR NOVA LOJA */}
        {activeTab === 'create' && (
          <form onSubmit={handleCreateStore} className="p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF]">
                  Código da Filial / Loja <span className="text-[#E31B23]">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: CENT-401 ou NIKE-105"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition uppercase font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF]">
                  Bandeira / Marca
                </label>
                <select
                  value={brand}
                  onChange={(e) => setBrand(e.target.value as any)}
                  className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition"
                >
                  {BRANDS.map((b) => (
                    <option key={b} value={b} className="bg-[#11161D] text-[#F5F7FA]">
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#9CA3AF]">
                Nome da Loja / Shopping <span className="text-[#E31B23]">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="Ex: Centauro - Shopping Eldorado"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#9CA3AF]">
                Cidade e Estado (UF)
              </label>
              <input
                type="text"
                placeholder="Ex: São Paulo - SP ou Curitiba - PR"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full px-3.5 py-2 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#252B35]/80 rounded-xl focus:outline-none focus:border-[#E31B23] transition"
              />
            </div>

            {/* CREDENCIAIS DE ACESSO DA NOVA LOJA (EXCLUSIVO PROGRAMADOR) */}
            <div className="p-3.5 rounded-xl bg-[#00C781]/5 border border-[#00C781]/25 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#00C781]">
                  Acesso Individual da Nova Filial
                </span>
                <span className="text-[10px] font-medium text-[#9CA3AF]">
                  Exclusivo Programador
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#9CA3AF]">
                    E-mail da Loja (opcional)
                  </label>
                  <input
                    type="email"
                    placeholder={code.trim() ? `${code.trim().toLowerCase()}@gruposbf.com.br` : 'Ex: cent-401@gruposbf.com.br'}
                    value={accessEmail}
                    onChange={(e) => setAccessEmail(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#0D1117] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] rounded-xl focus:outline-none focus:border-[#00C781] transition"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#9CA3AF]">
                    Senha Inicial (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Padrão: sbf@2026"
                    value={accessPassword}
                    onChange={(e) => setAccessPassword(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#0D1117] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] rounded-xl focus:outline-none focus:border-[#00C781] transition"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#252B35]">
              <button
                type="button"
                onClick={() => setActiveTab('list')}
                className="px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA] transition"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex items-center gap-2 px-5 py-2.5 bg-[#E31B23] hover:bg-[#B91C1C] text-white text-xs font-medium rounded-xl transition duration-150 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {isSubmitting ? 'Cadastrando...' : 'Cadastrar e Abrir Filial'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
