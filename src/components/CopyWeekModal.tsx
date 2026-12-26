'use client';

import React, { useMemo, useState, useEffect } from 'react';
import { Copy, X, Calendar, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  getDaysInMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  addDays,
  format,
  parseISO
} from 'date-fns';
import { authFetch } from '@/lib/apiClient';
import { appendLocalAuditLog } from '@/lib/localShiftStore';
import { CLTComplianceReport, EmployeeInfo, ShiftEntry } from '@/lib/types';

interface CopyWeekModalProps {
  isOpen: boolean;
  onClose: () => void;
  year: number;
  month: number;
  storeId: string;
  departmentId?: string;
  departmentName?: string;
  employees?: EmployeeInfo[];
  shifts?: ShiftEntry[];
  onCopied: (shifts: ShiftEntry[], complianceReport: CLTComplianceReport, message: string) => void;
}

export default function CopyWeekModal({
  isOpen,
  onClose,
  year,
  month,
  storeId,
  departmentId,
  departmentName,
  employees,
  shifts,
  onCopied
}: CopyWeekModalProps) {
  const weeks = useMemo(() => {
    const daysCount = getDaysInMonth(new Date(year, month - 1, 1));
    const allDates: string[] = [];
    for (let d = 1; d <= daysCount; d++) {
      allDates.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    const allDatesSet = new Set(allDates);
    const list: { index: number; label: string; inMonthCount: number; firstDay: string; lastDay: string }[] = [];
    let cursor = startOfWeek(parseISO(allDates[0]), { weekStartsOn: 1 });
    const lastEnd = endOfWeek(parseISO(allDates[allDates.length - 1]), { weekStartsOn: 1 });
    let idx = 0;
    while (cursor <= lastEnd) {
      const wEnd = endOfWeek(cursor, { weekStartsOn: 1 });
      const inMonth = eachDayOfInterval({ start: cursor, end: wEnd })
        .map((d) => format(d, 'yyyy-MM-dd'))
        .filter((d) => allDatesSet.has(d));
      if (inMonth.length > 0) {
        const firstDay = inMonth[0].slice(8, 10);
        const lastDay = inMonth[inMonth.length - 1].slice(8, 10);
        const mm = String(month).padStart(2, '0');
        list.push({
          index: idx,
          label: `Semana ${idx + 1} (${firstDay}/${mm} a ${lastDay}/${mm})`,
          inMonthCount: inMonth.length,
          firstDay,
          lastDay
        });
        idx++;
      }
      cursor = addDays(cursor, 7);
    }
    return list;
  }, [year, month]);

  const defaultSourceIndex = useMemo(() => {
    const firstFull = weeks.find((w) => w.inMonthCount === 7);
    return firstFull ? firstFull.index : 0;
  }, [weeks]);

  const [sourceWeekIndex, setSourceWeekIndex] = useState<number>(defaultSourceIndex);
  const [copyScope, setCopyScope] = useState<'full' | 'weekdays'>('full');
  const [copyToAll, setCopyToAll] = useState<boolean>(true);
  const [selectedTargets, setSelectedTargets] = useState<number[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSourceWeekIndex(defaultSourceIndex);
      setCopyToAll(true);
      setSelectedTargets([]);
      setError(null);
    }
  }, [isOpen, defaultSourceIndex]);

  if (!isOpen) return null;

  const toggleTarget = (idx: number) => {
    setCopyToAll(false);
    setSelectedTargets((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  };

  const handleConfirm = async () => {
    setError(null);
    const targets = copyToAll
      ? weeks.filter((w) => w.index !== sourceWeekIndex).map((w) => w.index)
      : selectedTargets.filter((i) => i !== sourceWeekIndex);

    if (targets.length === 0) {
      setError('Selecione ao menos uma semana de destino para copiar.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authFetch('/api/schedule/copy-week', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year,
          month,
          storeId,
          departmentId: departmentId || undefined,
          sourceWeekIndex,
          targetWeekIndices: targets,
          copyScope,
          clientEmployees: employees,
          clientShifts: shifts
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Erro ao copiar semana.');
        return;
      }
      if (data.auditLog) appendLocalAuditLog(data.auditLog);
      onCopied(data.shifts || [], data.complianceReport, data.message || 'Semanas copiadas com sucesso!');
      onClose();
    } catch (err) {
      console.error(err);
      setError('Erro de conexão ao copiar semanas.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#252B35] bg-[#11161D]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#1683FF]/15 border border-[#1683FF]/30 text-[#1683FF]">
              <Copy className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-heading font-bold text-[#F5F7FA]">
                Copiar Semana na Escala 5x2
              </h3>
              <p className="text-[11px] text-[#9CA3AF]">
                {departmentName ? `Time selecionado: ${departmentName}` : 'Aplicar para toda a loja'} • Proteção CLT automática
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#9CA3AF] hover:text-[#F5F7FA] hover:bg-[#161D27] rounded-lg transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && (
            <div className="p-3 rounded-xl text-xs bg-[#E31B23]/10 text-[#FF5252] border border-[#E31B23]/30 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* SEMANA DE ORIGEM */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#1683FF]" />
              1. Escolha a semana modelo (origem):
            </label>
            <select
              value={sourceWeekIndex}
              onChange={(e) => setSourceWeekIndex(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl focus:outline-none focus:border-[#1683FF]"
            >
              {weeks.map((w) => (
                <option key={w.index} value={w.index} className="bg-[#11161D]">
                  {w.label} {w.inMonthCount === 7 ? '— Semana completa' : `— ${w.inMonthCount} dias`}
                </option>
              ))}
            </select>
          </div>

          {/* ESCOPO: SEG A SEX OU SEG A DOM */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#F5F7FA] block">
              2. Dias a replicar:
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setCopyScope('weekdays')}
                className={`p-3 rounded-xl border text-left transition ${
                  copyScope === 'weekdays'
                    ? 'border-[#1683FF] bg-[#1683FF]/15 text-[#F5F7FA]'
                    : 'border-[#252B35] bg-[#11161D] text-[#9CA3AF] hover:text-[#F5F7FA]'
                }`}
              >
                <div className="text-xs font-semibold">Segunda a Sexta</div>
                <div className="text-[10.5px] opacity-80 mt-0.5">
                  Copia dias úteis mantendo rotação de sáb/dom
                </div>
              </button>
              <button
                type="button"
                onClick={() => setCopyScope('full')}
                className={`p-3 rounded-xl border text-left transition ${
                  copyScope === 'full'
                    ? 'border-[#00C781] bg-[#00C781]/15 text-[#F5F7FA]'
                    : 'border-[#252B35] bg-[#11161D] text-[#9CA3AF] hover:text-[#F5F7FA]'
                }`}
              >
                <div className="text-xs font-semibold">Semana Completa (Seg–Dom)</div>
                <div className="text-[10.5px] opacity-80 mt-0.5">
                  Copia os 7 dias respeitando limite de domingos
                </div>
              </button>
            </div>
          </div>

          {/* DESTINO */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#F5F7FA] block">
              3. Copiar para quais semanas?
            </label>
            <button
              type="button"
              onClick={() => {
                setCopyToAll(true);
                setSelectedTargets([]);
              }}
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between transition ${
                copyToAll
                  ? 'border-[#00C781] bg-[#00C781]/15 text-[#00C781]'
                  : 'border-[#252B35] bg-[#11161D] text-[#9CA3AF] hover:text-[#F5F7FA]'
              }`}
            >
              <span>Repetir para todas as demais semanas do mês</span>
              {copyToAll && <CheckCircle2 className="w-4 h-4" />}
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {weeks
                .filter((w) => w.index !== sourceWeekIndex)
                .map((w) => {
                  const isPicked = !copyToAll && selectedTargets.includes(w.index);
                  return (
                    <button
                      key={w.index}
                      type="button"
                      onClick={() => toggleTarget(w.index)}
                      className={`px-3 py-2 rounded-xl border text-xs text-left transition ${
                        isPicked
                          ? 'border-[#1683FF] bg-[#1683FF]/15 text-[#F5F7FA] font-medium'
                          : 'border-[#252B35] bg-[#11161D] text-[#9CA3AF] hover:text-[#F5F7FA]'
                      }`}
                    >
                      {w.label}
                    </button>
                  );
                })}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#00C781]/5 border border-[#00C781]/25 text-[11px] text-[#9CA3AF]">
            Férias, atestados, Natal (25/12) e Ano Novo (01/01) são preservados automaticamente, e o sistema ajusta qualquer conflito de 5x2 para não exibir erros na tela.
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-[#252B35] bg-[#11161D]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA] transition"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleConfirm}
            className="flex items-center gap-2 px-5 py-2.5 bg-[#1683FF] hover:bg-[#0E6CE0] text-white text-xs font-semibold rounded-xl transition disabled:opacity-50"
          >
            <Copy className="w-3.5 h-3.5" />
            {isSubmitting ? 'Copiando...' : 'Aplicar Cópia das Semanas'}
          </button>
        </div>
      </div>
    </div>
  );
}
