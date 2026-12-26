'use client';

import React, { useEffect, useState } from 'react';
import { AuthUser } from '@/lib/types';
import { authFetch } from '@/lib/apiClient';
import { appendLocalAuditLog } from '@/lib/localShiftStore';
import {
  X,
  KeyRound,
  ShieldCheck,
  Building2,
  Save,
  CheckCircle2,
  AlertCircle,
  Lock,
  Mail,
  UserCheck,
  UserX
} from 'lucide-react';

interface AccessManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function AccessManagerModal({ isOpen, onClose }: AccessManagerModalProps) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadUsers = async () => {
    setIsLoading(true);
    try {
      const res = await authFetch('/api/auth/users');
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
      }
    } catch (err) {
      console.error('Erro ao carregar acessos:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      setEditingId(null);
      loadUsers();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const startEdit = (u: AuthUser) => {
    setEditingId(u.id);
    setEditEmail(u.email);
    setEditPassword('');
    setEditActive(u.active);
    setFeedback(null);
  };

  const handleSave = async (u: AuthUser) => {
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/auth/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: u.id,
          email: u.role === 'SUPER_ADMIN' ? undefined : editEmail.trim(),
          newPassword: editPassword.trim() || undefined,
          active: u.role === 'SUPER_ADMIN' ? true : editActive
        })
      });
      const data = await res.json();
      if (res.ok) {
        if (data.auditLog) appendLocalAuditLog(data.auditLog);
        setFeedback({
          type: 'success',
          text: `Acesso de "${data.user.storeCode || data.user.email}" atualizado com sucesso!`
        });
        setEditingId(null);
        setEditPassword('');
        await loadUsers();
      } else {
        setFeedback({ type: 'error', text: data.error || 'Erro ao atualizar acesso.' });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Erro de conexão ao salvar acesso.' });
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
            <div className="w-10 h-10 rounded-xl bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/30 flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                Gerenciar Acessos — Exclusivo Programador
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                Gerencie e-mail, senha e bloqueio de cada loja. Apenas <strong className="text-[#00C781]">Sauro@gruposbf.com.br</strong> acessa todas as filiais.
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

        {/* Feedback */}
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

        {/* Lista de Acessos */}
        <div className="p-6 max-h-[520px] overflow-y-auto space-y-3">
          {isLoading ? (
            <p className="text-center py-8 text-xs text-[#9CA3AF]">Carregando acessos...</p>
          ) : (
            users.map((u) => {
              const isMaster = u.role === 'SUPER_ADMIN';
              const isEditing = editingId === u.id;

              return (
                <div
                  key={u.id}
                  className={`p-4 rounded-xl border transition ${
                    isMaster
                      ? 'bg-[#00C781]/5 border-[#00C781]/35'
                      : 'bg-[#11161D] border-[#252B35]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {isMaster ? (
                          <ShieldCheck className="w-4 h-4 text-[#00C781]" />
                        ) : (
                          <Building2 className="w-4 h-4 text-[#E31B23]" />
                        )}
                        <span className="text-xs font-semibold text-[#F5F7FA]">
                          {isMaster ? 'Programador (Master — Todas as Lojas)' : u.storeName || u.name}
                        </span>
                        {u.storeCode && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#E31B23]/15 text-[#E31B23] border border-[#E31B23]/30">
                            {u.storeCode}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            u.active
                              ? 'bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/30'
                              : 'bg-[#E31B23]/15 text-[#FF5252] border border-[#E31B23]/30'
                          }`}
                        >
                          {u.active ? 'Ativo' : 'Bloqueado'}
                        </span>
                      </div>
                      <div className="text-xs text-[#9CA3AF] font-mono flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-[#9CA3AF]" />
                        <span>{u.email}</span>
                        {u.storeCode && (
                          <span className="text-[10.5px] text-[#9CA3AF]/70">
                            (ou login via código {u.storeCode})
                          </span>
                        )}
                      </div>
                    </div>

                    {!isEditing && (
                      <button
                        type="button"
                        onClick={() => startEdit(u)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0D1117] hover:bg-[#161D27] text-[#F5F7FA] border border-[#252B35] hover:border-[#00C781]/50 transition self-start sm:self-center"
                      >
                        {isMaster ? 'Alterar Senha' : 'Editar Acesso'}
                      </button>
                    )}
                  </div>

                  {isEditing && (
                    <div className="mt-4 pt-4 border-t border-[#252B35] space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {!isMaster && (
                          <div className="space-y-1">
                            <label className="text-[11px] text-[#9CA3AF] flex items-center gap-1">
                              <Mail className="w-3 h-3" /> E-mail de Acesso da Loja
                            </label>
                            <input
                              type="email"
                              value={editEmail}
                              onChange={(e) => setEditEmail(e.target.value)}
                              className="w-full px-3 py-2 text-xs font-mono bg-[#050608] text-[#F5F7FA] border border-[#252B35] rounded-lg focus:outline-none focus:border-[#00C781]"
                            />
                          </div>
                        )}
                        <div className="space-y-1">
                          <label className="text-[11px] text-[#9CA3AF] flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Nova Senha (deixe vazio para manter)
                          </label>
                          <input
                            type="text"
                            placeholder="Mínimo 4 caracteres"
                            value={editPassword}
                            onChange={(e) => setEditPassword(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono bg-[#050608] text-[#F5F7FA] border border-[#252B35] rounded-lg focus:outline-none focus:border-[#00C781]"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        {!isMaster ? (
                          <button
                            type="button"
                            onClick={() => setEditActive((v) => !v)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                              editActive
                                ? 'bg-[#00C781]/10 text-[#00C781] border-[#00C781]/30'
                                : 'bg-[#E31B23]/10 text-[#FF5252] border-[#E31B23]/30'
                            }`}
                          >
                            {editActive ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5" /> Acesso Liberado
                              </>
                            ) : (
                              <>
                                <UserX className="w-3.5 h-3.5" /> Acesso Bloqueado
                              </>
                            )}
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#00C781]">
                            Conta master fixa: Sauro@gruposbf.com.br
                          </span>
                        )}

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1.5 text-xs text-[#9CA3AF] hover:text-[#F5F7FA]"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleSave(u)}
                            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#00C781] hover:bg-[#00A86B] text-[#050608] transition disabled:opacity-50"
                          >
                            <Save className="w-3.5 h-3.5" />
                            {isSaving ? 'Salvando...' : 'Salvar'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
