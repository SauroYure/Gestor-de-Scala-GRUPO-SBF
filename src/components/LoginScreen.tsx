'use client';

import React, { useState } from 'react';
import { AuthUser } from '@/lib/types';
import { setStoredAuthToken } from '@/lib/apiClient';
import { Lock, Mail, Eye, EyeOff, ShieldCheck, AlertCircle, LogIn } from 'lucide-react';

interface LoginScreenProps {
  onLoginSuccess: (user: AuthUser) => void;
  noticeMessage?: string | null;
}

export default function LoginScreen({ onLoginSuccess, noticeMessage }: LoginScreenProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!identifier.trim() || !password) {
      setErrorMessage('Preencha o e-mail (ou código da loja) e a senha.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: identifier.trim(),
          password
        })
      });

      const data = await res.json();
      if (res.ok && data.user) {
        if (data.token) {
          setStoredAuthToken(data.token);
        }
        onLoginSuccess(data.user);
      } else {
        setErrorMessage(data.error || 'Credenciais inválidas.');
      }
    } catch {
      setErrorMessage('Erro de conexão com o servidor. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md bg-[#0D1117] border border-[#252B35] rounded-2xl shadow-2xl overflow-hidden">
        {/* Topo corporativo */}
        <div className="px-7 pt-7 pb-5 border-b border-[#252B35] bg-[#11161D] text-center">
          <div className="inline-flex relative mb-3">
            <img
              src="/logo-sbf.jpg"
              alt="Logo Grupo SBF"
              className="w-14 h-14 rounded-2xl object-cover border border-[#252B35] shadow-md"
            />
            <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#00C781] border-2 border-[#11161D]" />
          </div>
          <h1 className="text-xl font-heading font-bold text-[#F5F7FA] tracking-tight">
            Gestor de Escala <span className="text-[#00C781]">5x2 CLT</span>
          </h1>
          <p className="text-xs text-[#9CA3AF] mt-1">
            Acesso Corporativo Grupo SBF • Controle Isolado por Filial
          </p>
        </div>

        {/* Formulário */}
        <form onSubmit={handleSubmit} className="p-7 space-y-5">
          {(errorMessage || noticeMessage) && (
            <div className="p-3 rounded-xl text-xs font-medium bg-[#E31B23]/10 text-[#FF5252] border border-[#E31B23]/30 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMessage || noticeMessage}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#E31B23]" />
              E-mail ou Código da Loja
            </label>
            <input
              type="text"
              autoFocus
              autoComplete="username"
              placeholder="Ex: ce-0056@gruposbf.com.br ou CE-0056"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs bg-[#050608] text-[#F5F7FA] placeholder-[#9CA3AF]/50 border border-[#252B35] hover:border-[#3E4756] rounded-xl focus:outline-none focus:border-[#E31B23] transition"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#E31B23]" />
              Senha de Acesso
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Digite sua senha"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-3.5 pr-10 py-2.5 text-xs bg-[#050608] text-[#F5F7FA] placeholder-[#9CA3AF]/50 border border-[#252B35] hover:border-[#3E4756] rounded-xl focus:outline-none focus:border-[#E31B23] transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#F5F7FA] transition"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-[#E31B23] hover:bg-[#B91C1C] text-white text-xs font-semibold rounded-xl transition shadow-sm hover:shadow-md disabled:opacity-50"
          >
            <LogIn className="w-4 h-4" />
            {isLoading ? 'Autenticando...' : 'Entrar no Sistema'}
          </button>

          <div className="pt-4 border-t border-[#252B35] flex items-start gap-2.5 text-[11px] text-[#9CA3AF] leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[#00C781] flex-shrink-0 mt-0.5" />
            <span>
              Cada filial visualiza exclusivamente sua própria equipe e escala 5x2. O acesso multi-loja é restrito ao e-mail master do programador.
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}
