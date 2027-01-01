'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AuthUser, EmployeeInfo, FeedbackEntry } from '@/lib/types';
import { authFetch } from '@/lib/apiClient';
import {
  appendLocalAuditLog,
  markLocalFeedbackDeleted,
  mergeFeedbacksWithLocalOverrides,
  saveLocalFeedbackOverride
} from '@/lib/localShiftStore';
import { getPdfWatermarkDataUrl } from '@/lib/pdfWatermark';
import SignaturePad from '@/components/SignaturePad';
import {
  X,
  MessageSquareText,
  Users,
  History,
  Search,
  Calendar,
  UserCheck,
  Briefcase,
  FileText,
  Printer,
  FileDown,
  Lock,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Clock,
  Save,
  PenTool,
  Eye,
  Trash2
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { ptBR } from 'date-fns/locale';

interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeId: string;
  storeName?: string;
  storeCode?: string;
  currentUser: AuthUser;
  employees: EmployeeInfo[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBrDate(isoDate?: string | null): string {
  if (!isoDate) return '-';
  try {
    return format(parseISO(isoDate), 'dd/MM/yyyy', { locale: ptBR });
  } catch {
    return isoDate;
  }
}

function formatBrDateTime(iso?: string | null): string {
  if (!iso) return '-';
  try {
    return format(new Date(iso), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
  } catch {
    return iso;
  }
}

function getSignatureBadge(fb: FeedbackEntry): {
  label: string;
  cls: string;
  bothSigned: boolean;
} {
  const hasEmp = Boolean(fb.employeeSignature);
  const hasMgr = Boolean(fb.managerSignature);
  if (hasEmp && hasMgr) {
    return {
      label: 'Assinado por ambos',
      cls: 'bg-[#00C781]/15 text-[#00C781] border-[#00C781]/35',
      bothSigned: true
    };
  }
  if (hasEmp && !hasMgr) {
    return {
      label: 'Pendente: Responsável',
      cls: 'bg-[#FFC400]/15 text-[#FFC400] border-[#FFC400]/35',
      bothSigned: false
    };
  }
  if (!hasEmp && hasMgr) {
    return {
      label: 'Pendente: Colaborador',
      cls: 'bg-[#FFC400]/15 text-[#FFC400] border-[#FFC400]/35',
      bothSigned: false
    };
  }
  return {
    label: 'Sem assinaturas',
    cls: 'bg-[#E31B23]/15 text-[#FF5252] border-[#E31B23]/35',
    bothSigned: false
  };
}

/**
 * Gera um documento corporativo A4 Retrato profissional com todas as informações
 * e ambas as assinaturas digitais em um iframe isolado para Impressão / Salvar como PDF.
 */
async function printOrSaveFeedbackPdf(
  fb: FeedbackEntry,
  storeName?: string,
  storeCode?: string
) {
  const watermarkSrc = await getPdfWatermarkDataUrl(0.14);
  const resolvedStore = fb.storeName || storeName || 'Grupo SBF';
  const resolvedCode = fb.storeCode || storeCode || 'SBF';
  const sigBadge = getSignatureBadge(fb);
  const sigStatus = sigBadge.label;
  const safeNameSlug = fb.employeeName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const docTitle = `Feedback_${safeNameSlug}_${fb.feedbackDate}`;

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    @page { size: A4 portrait; margin: 13mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
      color: #000000;
      background: #ffffff;
      margin: 0;
      padding: 0;
      font-size: 11pt;
      line-height: 1.5;
    }
    .doc-header {
      border-bottom: 3px solid #B91C1C;
      padding-bottom: 12px;
      margin-bottom: 18px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }
    .brand-pill {
      display: inline-block;
      background: #111827;
      color: #ffffff;
      font-weight: 900;
      font-size: 9.5pt;
      letter-spacing: 0.08em;
      padding: 4px 10px;
      border-radius: 4px;
      border-left: 4px solid #E31B23;
      margin-bottom: 6px;
    }
    h1 {
      margin: 0;
      font-size: 16pt;
      font-weight: 900;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      color: #000000;
    }
    .subtitle {
      margin: 4px 0 0;
      font-size: 10pt;
      color: #1F2937;
    }
    .meta-right {
      text-align: right;
      font-size: 9pt;
      color: #111827;
    }
    .meta-right strong { color: #000000; }
    .status-pill {
      display: inline-block;
      margin-top: 5px;
      padding: 3px 9px;
      border-radius: 4px;
      font-size: 8.5pt;
      font-weight: 800;
      text-transform: uppercase;
      border: 1.5px solid ${sigBadge.bothSigned ? '#047857' : '#B45309'};
      background: ${sigBadge.bothSigned ? '#D1FAE5' : '#FEF3C7'};
      color: ${sigBadge.bothSigned ? '#064E3B' : '#78350F'};
    }
    .info-grid {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 18px;
      font-size: 10pt;
    }
    .info-grid td {
      border: 1.5px solid #374151;
      padding: 8px 11px;
      vertical-align: top;
      background: #FFFFFF;
    }
    .info-label {
      display: block;
      font-size: 8pt;
      font-weight: 800;
      text-transform: uppercase;
      color: #374151;
      letter-spacing: 0.04em;
      margin-bottom: 3px;
    }
    .info-value {
      font-weight: 700;
      font-size: 10.5pt;
      color: #000000;
    }
    .section {
      margin-bottom: 16px;
    }
    .section-title {
      font-size: 9.5pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #FFFFFF;
      background: #1F2937;
      border: 1.5px solid #111827;
      border-bottom: none;
      padding: 7px 12px;
      border-radius: 5px 5px 0 0;
    }
    .section-body {
      border: 1.5px solid #374151;
      padding: 13px 15px;
      border-radius: 0 0 5px 5px;
      min-height: 95px;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 10.5pt;
      color: #000000;
      background: #FFFFFF;
    }
    .notes-body {
      min-height: 55px;
    }
    .signatures {
      margin-top: 24px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 22px;
      page-break-inside: avoid;
    }
    .sig-card {
      border: 1.5px solid #374151;
      border-radius: 6px;
      padding: 12px;
      text-align: center;
      background: #F9FAFB;
    }
    .sig-img-wrap {
      height: 100px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #FFFFFF;
      border: 1.5px solid #6B7280;
      border-radius: 4px;
      margin-bottom: 8px;
      overflow: hidden;
    }
    .sig-img-wrap img {
      max-width: 100%;
      max-height: 94px;
      object-fit: contain;
      filter: contrast(1.45);
    }
    .sig-pending {
      font-size: 9.5pt;
      color: #4B5563;
      font-style: italic;
      font-weight: 600;
    }
    .sig-line {
      border-top: 1.5px solid #000000;
      padding-top: 6px;
      margin-top: 4px;
    }
    .sig-name {
      font-size: 10.5pt;
      font-weight: 800;
      color: #000000;
    }
    .sig-role {
      font-size: 8.5pt;
      font-weight: 700;
      color: #1F2937;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .doc-footer {
      margin-top: 22px;
      padding-top: 10px;
      border-top: 1.5px solid #374151;
      font-size: 8.5pt;
      color: #1F2937;
      font-weight: 600;
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    /* WATERMARK TEMPORÁRIA — ZEPHYRA */
    .pdf-watermark {
      position: fixed;
      top: 50%;
      left: 50%;
      width: 115mm;
      height: 115mm;
      margin-top: -57.5mm;
      margin-left: -57.5mm;
      pointer-events: none;
      z-index: 9999;
    }
    .pdf-watermark img {
      width: 100%;
      height: 100%;
      display: block;
      object-fit: contain;
      border-radius: 50%;
    }
  </style>
</head>
<body>
  <div class="pdf-watermark"><img src="${escapeHtml(watermarkSrc)}" alt="" /></div>
  <div class="doc-header">
    <div>
      <span class="brand-pill">GRUPO SBF</span>
      <h1>Registro de Feedback Corporativo</h1>
      <p class="subtitle">Unidade / Filial: <strong>${escapeHtml(resolvedStore)} (${escapeHtml(resolvedCode)})</strong></p>
    </div>
    <div class="meta-right">
      <div>Protocolo: <strong>${escapeHtml(fb.id)}</strong></div>
      <div>Data do Feedback: <strong>${escapeHtml(formatBrDate(fb.feedbackDate))}</strong></div>
      <div class="status-pill">${escapeHtml(sigStatus)}</div>
    </div>
  </div>

  <table class="info-grid">
    <tr>
      <td style="width: 55%;">
        <span class="info-label">Colaborador</span>
        <span class="info-value">${escapeHtml(fb.employeeName)}</span>
      </td>
      <td style="width: 25%;">
        <span class="info-label">Matrícula</span>
        <span class="info-value">${escapeHtml(fb.employeeMatricula || '-')}</span>
      </td>
      <td style="width: 20%;">
        <span class="info-label">Data</span>
        <span class="info-value">${escapeHtml(formatBrDate(fb.feedbackDate))}</span>
      </td>
    </tr>
    <tr>
      <td>
        <span class="info-label">Cargo / Função</span>
        <span class="info-value">${escapeHtml(fb.employeeRole || 'Colaborador')}</span>
      </td>
      <td colspan="2">
        <span class="info-label">Responsável pelo Feedback</span>
        <span class="info-value">${escapeHtml(fb.responsibleName)}</span>
      </td>
    </tr>
  </table>

  <div class="section">
    <div class="section-title">Descrição do Feedback</div>
    <div class="section-body">${escapeHtml(fb.description)}</div>
  </div>

  ${
    fb.additionalNotes
      ? `<div class="section">
    <div class="section-title">Observações Adicionais / Plano de Ação</div>
    <div class="section-body notes-body">${escapeHtml(fb.additionalNotes)}</div>
  </div>`
      : ''
  }

  <div class="signatures">
    <div class="sig-card">
      <div class="sig-img-wrap">
        ${
          fb.employeeSignature
            ? `<img src="${fb.employeeSignature}" alt="Assinatura do Colaborador" />`
            : `<span class="sig-pending">Assinatura pendente</span>`
        }
      </div>
      <div class="sig-line">
        <div class="sig-name">${escapeHtml(fb.employeeName)}</div>
        <div class="sig-role">Assinatura do Colaborador</div>
      </div>
    </div>

    <div class="sig-card">
      <div class="sig-img-wrap">
        ${
          fb.managerSignature
            ? `<img src="${fb.managerSignature}" alt="Assinatura do Responsável" />`
            : `<span class="sig-pending">Assinatura pendente</span>`
        }
      </div>
      <div class="sig-line">
        <div class="sig-name">${escapeHtml(fb.responsibleName)}</div>
        <div class="sig-role">Assinatura do Responsável</div>
      </div>
    </div>
  </div>

  <div class="doc-footer">
    <span>Documento interno confidencial — Grupo SBF • Registrado por ${escapeHtml(fb.createdByEmail)} em ${escapeHtml(formatBrDateTime(fb.createdAt))}</span>
    <span>${fb.finalized ? `Finalizado em ${escapeHtml(formatBrDateTime(fb.finalizedAt || fb.updatedAt))}` : `Atualizado em ${escapeHtml(formatBrDateTime(fb.updatedAt))}`}</span>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '1100px';
  iframe.style.height = '1400px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const originalTitle = document.title;
  document.title = docTitle;

  const iframeDoc = iframe.contentWindow?.document;
  if (!iframeDoc) {
    document.body.removeChild(iframe);
    document.title = originalTitle;
    return;
  }

  iframeDoc.open();
  iframeDoc.write(html);
  iframeDoc.close();

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        document.title = originalTitle;
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1000);
    }
  };

  const wmImg = iframeDoc.querySelector('.pdf-watermark img') as HTMLImageElement | null;
  if (wmImg && !wmImg.complete) {
    wmImg.onload = () => setTimeout(triggerPrint, 80);
    wmImg.onerror = () => setTimeout(triggerPrint, 80);
    setTimeout(triggerPrint, 700);
  } else {
    setTimeout(triggerPrint, 250);
  }
}

export default function FeedbackModal({
  isOpen,
  onClose,
  storeId,
  storeName,
  storeCode,
  currentUser,
  employees
}: FeedbackModalProps) {
  const [view, setView] = useState<'employees' | 'create' | 'history' | 'detail'>('employees');
  const [feedbacks, setFeedbacks] = useState<FeedbackEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Filtros
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [signatureFilter, setSignatureFilter] = useState<'all' | 'signed' | 'pending'>('all');

  // Formulário de novo feedback
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeInfo | null>(null);
  const [feedbackDate, setFeedbackDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [responsibleName, setResponsibleName] = useState(currentUser.name || '');
  const [description, setDescription] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [employeeSignature, setEmployeeSignature] = useState<string | null>(null);
  const [managerSignature, setManagerSignature] = useState<string | null>(null);

  // Detalhe / Complemento de assinatura pendente
  const [selectedFeedback, setSelectedFeedback] = useState<FeedbackEntry | null>(null);
  const [pendingEmpSig, setPendingEmpSig] = useState<string | null>(null);
  const [pendingMgrSig, setPendingMgrSig] = useState<string | null>(null);

  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadFeedbacks = async () => {
    if (!storeId) return;
    setIsLoading(true);
    try {
      const res = await authFetch(`/api/feedbacks?storeId=${encodeURIComponent(storeId)}`);
      if (res.ok) {
        const data = await res.json();
        const serverList: FeedbackEntry[] = data.feedbacks || [];
        const resolved = data.cloudPersistent
          ? serverList
          : mergeFeedbacksWithLocalOverrides(storeId, serverList);
        setFeedbacks(resolved);
      } else {
        setFeedbacks(mergeFeedbacksWithLocalOverrides(storeId, []));
      }
    } catch {
      setFeedbacks(mergeFeedbacksWithLocalOverrides(storeId, []));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setView('employees');
    setSelectedEmployee(null);
    setSelectedFeedback(null);
    setFeedbackBanner(null);
    setEmployeeSearch('');
    setHistorySearch('');
    setSignatureFilter('all');
    loadFeedbacks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, storeId]);

  const feedbackCountByEmployee = useMemo(() => {
    const map = new Map<string, number>();
    for (const fb of feedbacks) {
      map.set(fb.employeeId, (map.get(fb.employeeId) || 0) + 1);
    }
    return map;
  }, [feedbacks]);

  const filteredEmployees = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.matricula.toLowerCase().includes(q) ||
        (e.role && e.role.toLowerCase().includes(q)) ||
        (e.departmentName && e.departmentName.toLowerCase().includes(q))
    );
  }, [employees, employeeSearch]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return feedbacks.filter((fb) => {
      const badge = getSignatureBadge(fb);
      if (signatureFilter === 'signed' && !badge.bothSigned) return false;
      if (signatureFilter === 'pending' && badge.bothSigned) return false;
      if (!q) return true;
      return (
        fb.employeeName.toLowerCase().includes(q) ||
        fb.responsibleName.toLowerCase().includes(q) ||
        fb.description.toLowerCase().includes(q) ||
        (fb.employeeRole && fb.employeeRole.toLowerCase().includes(q))
      );
    });
  }, [feedbacks, historySearch, signatureFilter]);

  if (!isOpen) return null;

  const handleSelectEmployeeForFeedback = (emp: EmployeeInfo) => {
    setSelectedEmployee(emp);
    setFeedbackDate(new Date().toISOString().slice(0, 10));
    setResponsibleName(currentUser.name || '');
    setDescription('');
    setAdditionalNotes('');
    setEmployeeSignature(null);
    setManagerSignature(null);
    setFeedbackBanner(null);
    setView('create');
  };

  const handleOpenDetail = (fb: FeedbackEntry) => {
    setSelectedFeedback(fb);
    setPendingEmpSig(fb.employeeSignature || null);
    setPendingMgrSig(fb.managerSignature || null);
    setFeedbackBanner(null);
    setView('detail');
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployee) return;

    if (!responsibleName.trim() || !description.trim()) {
      setFeedbackBanner({
        type: 'error',
        text: 'Preencha o responsável e a descrição do feedback antes de salvar.'
      });
      return;
    }

    setIsSaving(true);
    setFeedbackBanner(null);
    try {
      const res = await authFetch('/api/feedbacks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storeId,
          employeeId: selectedEmployee.id,
          employeeName: selectedEmployee.name,
          employeeRole: selectedEmployee.role || null,
          employeeMatricula: selectedEmployee.matricula,
          departmentName: selectedEmployee.departmentName || null,
          feedbackDate,
          responsibleName: responsibleName.trim(),
          description: description.trim(),
          additionalNotes: additionalNotes.trim() || null,
          employeeSignature,
          managerSignature
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setFeedbackBanner({ type: 'error', text: data.error || 'Erro ao salvar feedback.' });
        return;
      }

      const saved: FeedbackEntry = data.feedback;
      saveLocalFeedbackOverride(storeId, saved);
      if (data.auditLog) appendLocalAuditLog(data.auditLog);

      setFeedbacks((prev) => [saved, ...prev.filter((f) => f.id !== saved.id)]);
      setSelectedFeedback(saved);
      setPendingEmpSig(saved.employeeSignature || null);
      setPendingMgrSig(saved.managerSignature || null);
      setView('detail');
      setFeedbackBanner({
        type: 'success',
        text: saved.finalized
          ? `Feedback de "${saved.employeeName}" registrado e finalizado com ambas as assinaturas!`
          : `Feedback de "${saved.employeeName}" salvo com sucesso! Você pode coletar a assinatura pendente depois ou imprimir agora.`
      });
    } catch {
      setFeedbackBanner({ type: 'error', text: 'Erro de conexão ao salvar o feedback.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCompleteSignatures = async () => {
    if (!selectedFeedback || selectedFeedback.finalized) return;

    const addedEmp = !selectedFeedback.employeeSignature && Boolean(pendingEmpSig);
    const addedMgr = !selectedFeedback.managerSignature && Boolean(pendingMgrSig);
    if (!addedEmp && !addedMgr) {
      setFeedbackBanner({
        type: 'error',
        text: 'Desenhe ao menos uma assinatura pendente antes de salvar.'
      });
      return;
    }

    setIsSaving(true);
    setFeedbackBanner(null);
    try {
      const res = await authFetch('/api/feedbacks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedFeedback.id,
          employeeSignature: pendingEmpSig,
          managerSignature: pendingMgrSig,
          fallbackFeedback: selectedFeedback
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setFeedbackBanner({ type: 'error', text: data.error || 'Não foi possível salvar a assinatura.' });
        return;
      }

      const updated: FeedbackEntry = data.feedback;
      saveLocalFeedbackOverride(storeId, updated);
      if (data.auditLog) appendLocalAuditLog(data.auditLog);

      setFeedbacks((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
      setSelectedFeedback(updated);
      setPendingEmpSig(updated.employeeSignature || null);
      setPendingMgrSig(updated.managerSignature || null);
      setFeedbackBanner({
        type: 'success',
        text: updated.finalized
          ? 'Assinaturas concluídas! Documento finalizado e protegido contra alterações.'
          : 'Assinatura registrada com sucesso!'
      });
    } catch {
      setFeedbackBanner({ type: 'error', text: 'Erro de conexão ao atualizar assinatura.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteFeedback = async (fb: FeedbackEntry) => {
    const confirmed = window.confirm(
      `Tem certeza que deseja apagar o feedback de "${fb.employeeName}" (${formatBrDate(fb.feedbackDate)} • ${fb.id})? Esta ação não pode ser desfeita.`
    );
    if (!confirmed) return;

    setIsSaving(true);
    setFeedbackBanner(null);
    try {
      const qs = new URLSearchParams({
        id: fb.id,
        storeId: fb.storeId || storeId,
        employeeName: fb.employeeName
      });
      const res = await authFetch(`/api/feedbacks?${qs.toString()}`, {
        method: 'DELETE'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedbackBanner({ type: 'error', text: data.error || 'Não foi possível apagar o feedback.' });
        return;
      }

      markLocalFeedbackDeleted(fb.storeId || storeId, fb.id);
      if (data.auditLog) appendLocalAuditLog(data.auditLog);

      setFeedbacks((prev) => prev.filter((item) => item.id !== fb.id));
      if (selectedFeedback?.id === fb.id) {
        setSelectedFeedback(null);
        setView('history');
      }
      setFeedbackBanner({
        type: 'success',
        text: `Feedback de "${fb.employeeName}" (${formatBrDate(fb.feedbackDate)}) apagado com sucesso.`
      });
    } catch {
      setFeedbackBanner({ type: 'error', text: 'Erro de conexão ao apagar o feedback.' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* HEADER */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#252B35] bg-[#11161D] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/35 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-heading font-bold text-[#F5F7FA]">
                Feedback Corporativo — Grupo SBF
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                {storeName ? `${storeName} (${storeCode || 'SBF'}) • ` : ''}
                Registro formal de feedbacks com assinaturas digitais, histórico e PDF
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

        {/* NAVEGAÇÃO PRINCIPAL DO MÓDULO */}
        <div className="flex items-center justify-between border-b border-[#252B35] bg-[#11161D] px-5 sm:px-6 overflow-x-auto shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setView('employees');
                setFeedbackBanner(null);
              }}
              className={`py-3 px-4 text-xs font-medium border-b-2 transition flex items-center gap-2 whitespace-nowrap ${
                view === 'employees' || view === 'create'
                  ? 'border-[#00C781] text-[#F5F7FA] font-semibold'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#F5F7FA]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Colaboradores ({employees.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setView('history');
                setFeedbackBanner(null);
              }}
              className={`py-3 px-4 text-xs font-medium border-b-2 transition flex items-center gap-2 whitespace-nowrap ${
                view === 'history' || view === 'detail'
                  ? 'border-[#00C781] text-[#F5F7FA] font-semibold'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#F5F7FA]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Histórico de Feedbacks ({feedbacks.length})
            </button>
          </div>

          {(view === 'create' || view === 'detail') && (
            <button
              type="button"
              onClick={() => {
                setView(view === 'create' ? 'employees' : 'history');
                setFeedbackBanner(null);
              }}
              className="text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA] inline-flex items-center gap-1 py-2 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar
            </button>
          )}
        </div>

        {/* MENSAGEM DE FEEDBACK */}
        {feedbackBanner && (
          <div
            className={`mx-5 sm:mx-6 mt-4 p-3 rounded-xl text-xs font-medium border flex items-center gap-2 shrink-0 ${
              feedbackBanner.type === 'success'
                ? 'bg-[#00C781]/10 text-[#00C781] border-[#00C781]/30'
                : 'bg-[#E31B23]/10 text-[#FF5252] border-[#E31B23]/30'
            }`}
          >
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedbackBanner.text}</span>
          </div>
        )}

        {/* CONTEÚDO PRINCIPAL */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1">
          {/* TELA 1: LISTAGEM DE COLABORADORES ATIVOS */}
          {view === 'employees' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
                  <input
                    type="text"
                    placeholder="Pesquisar colaborador por nome, cargo ou matrícula..."
                    value={employeeSearch}
                    onChange={(e) => setEmployeeSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 text-xs bg-[#050608] text-[#F5F7FA] placeholder-[#9CA3AF]/50 border border-[#252B35] hover:border-[#3E4756] rounded-xl focus:outline-none focus:border-[#00C781] transition"
                  />
                </div>
                <span className="text-[11px] text-[#9CA3AF]">
                  Clique em um colaborador para registrar um novo feedback
                </span>
              </div>

              {filteredEmployees.length === 0 ? (
                <div className="py-12 text-center rounded-xl border border-dashed border-[#252B35] text-xs text-[#9CA3AF]">
                  Nenhum colaborador encontrado para &ldquo;{employeeSearch}&rdquo;.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredEmployees.map((emp) => {
                    const count = feedbackCountByEmployee.get(emp.id) || 0;
                    return (
                      <button
                        key={emp.id}
                        type="button"
                        onClick={() => handleSelectEmployeeForFeedback(emp)}
                        className="text-left p-4 rounded-xl bg-[#11161D] hover:bg-[#161D27] border border-[#252B35] hover:border-[#00C781]/60 transition group space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-[#00C781]/10 text-[#00C781] border border-[#00C781]/30 flex items-center justify-center font-heading font-bold text-sm shrink-0">
                              {emp.name.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#F5F7FA] group-hover:text-[#00C781] truncate transition">
                                {emp.name}
                              </div>
                              <div className="text-[11px] text-[#9CA3AF] truncate flex items-center gap-1 mt-0.5">
                                <Briefcase className="w-3 h-3 shrink-0" />
                                <span className="truncate">{emp.role || 'Colaborador'}</span>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-1.5 border-t border-[#252B35]/70 text-[10.5px]">
                          <span className="font-mono text-[#E31B23]">{emp.matricula}</span>
                          <span className="text-[#9CA3AF]">
                            {count > 0 ? (
                              <strong className="text-[#00C781]">
                                {count} {count === 1 ? 'feedback' : 'feedbacks'}
                              </strong>
                            ) : (
                              'Registrar feedback →'
                            )}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TELA 2: FORMULÁRIO DE REGISTRO DE FEEDBACK + 2 ASSINATURAS DIGITAIS */}
          {view === 'create' && selectedEmployee && (
            <form onSubmit={handleSubmitFeedback} className="space-y-5">
              {/* DADOS AUTOMÁTICOS DO COLABORADOR */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 p-4 rounded-xl bg-[#11161D] border border-[#252B35]">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-[11px] font-medium text-[#9CA3AF] block">
                    Nome do Colaborador (automático)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={selectedEmployee.name}
                    className="w-full px-3 py-2 text-xs font-semibold bg-[#050608] text-[#F5F7FA] border border-[#252B35] rounded-xl cursor-not-allowed opacity-90"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#9CA3AF] block">
                    Cargo / Função (automático)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={selectedEmployee.role || 'Colaborador'}
                    className="w-full px-3 py-2 text-xs bg-[#050608] text-[#F5F7FA] border border-[#252B35] rounded-xl cursor-not-allowed opacity-90"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[#00C781] flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    Data do Feedback *
                  </label>
                  <input
                    type="date"
                    required
                    value={feedbackDate}
                    onChange={(e) => setFeedbackDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#050608] text-[#F5F7FA] border border-[#252B35] hover:border-[#00C781]/50 rounded-xl focus:outline-none focus:border-[#00C781]"
                  />
                </div>
              </div>

              {/* RESPONSÁVEL PELO FEEDBACK */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#00C781]" />
                  Responsável pelo Feedback <span className="text-[#E31B23]">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Nome do gerente, supervisor ou líder responsável"
                  value={responsibleName}
                  onChange={(e) => setResponsibleName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#3E4756] rounded-xl focus:outline-none focus:border-[#00C781]"
                />
              </div>

              {/* DESCRIÇÃO AMPLA DO FEEDBACK */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#FFC400]" />
                  Descrição do Feedback <span className="text-[#E31B23]">*</span>
                </label>
                <textarea
                  required
                  rows={6}
                  placeholder="Descreva os pontos positivos, oportunidades de melhoria, metas acordadas e alinhamentos realizados com o colaborador..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs leading-relaxed bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#3E4756] rounded-xl focus:outline-none focus:border-[#00C781] resize-y"
                />
              </div>

              {/* OBSERVAÇÕES ADICIONAIS */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#9CA3AF]">
                  Observações Adicionais / Plano de Ação (Opcional)
                </label>
                <textarea
                  rows={3}
                  placeholder="Anotações complementares, prazos de acompanhamento ou comentários do colaborador..."
                  value={additionalNotes}
                  onChange={(e) => setAdditionalNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs leading-relaxed bg-[#11161D] text-[#F5F7FA] placeholder-[#9CA3AF]/40 border border-[#252B35] hover:border-[#3E4756] rounded-xl focus:outline-none focus:border-[#00C781] resize-y"
                />
              </div>

              {/* DUAS ASSINATURAS DIGITAIS INDEPENDENTES */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <SignaturePad
                  label="Assinatura do Colaborador"
                  subtitle={selectedEmployee.name}
                  value={employeeSignature}
                  onChange={setEmployeeSignature}
                />
                <SignaturePad
                  label="Assinatura do Responsável"
                  subtitle={responsibleName || 'Responsável pelo feedback'}
                  value={managerSignature}
                  onChange={setManagerSignature}
                />
              </div>

              <div className="p-3 rounded-xl bg-[#00C781]/5 border border-[#00C781]/25 text-[11px] text-[#9CA3AF] flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-[#00C781] shrink-0" />
                <span>
                  Quando salvo com <strong>ambas as assinaturas</strong>, o documento é finalizado e bloqueado contra alterações silenciosas para segurança da documentação interna.
                </span>
              </div>

              {/* BOTÕES DE AÇÃO */}
              <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-[#252B35]">
                <button
                  type="button"
                  onClick={() => setView('employees')}
                  className="px-4 py-2.5 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F7FA] transition"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex items-center gap-2 px-5 py-2.5 bg-[#00C781] hover:bg-[#00A86B] text-[#050608] text-xs font-bold rounded-xl transition disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {isSaving ? 'Salvando Feedback...' : 'Salvar Registro de Feedback'}
                </button>
              </div>
            </form>
          )}

          {/* TELA 3: HISTÓRICO DE FEEDBACKS */}
          {view === 'history' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
                  <input
                    type="text"
                    placeholder="Buscar no histórico por colaborador, responsável ou descrição..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-xs bg-[#050608] text-[#F5F7FA] placeholder-[#9CA3AF]/50 border border-[#252B35] rounded-xl focus:outline-none focus:border-[#00C781]"
                  />
                </div>
                <select
                  value={signatureFilter}
                  onChange={(e) => setSignatureFilter(e.target.value as any)}
                  className="px-3 py-2 text-xs bg-[#11161D] text-[#F5F7FA] border border-[#252B35] rounded-xl focus:outline-none focus:border-[#00C781]"
                >
                  <option value="all">Todas as assinaturas</option>
                  <option value="signed">Assinado por ambos</option>
                  <option value="pending">Pendente de assinatura</option>
                </select>
              </div>

              {isLoading ? (
                <p className="py-12 text-center text-xs text-[#9CA3AF]">Carregando histórico de feedbacks...</p>
              ) : filteredHistory.length === 0 ? (
                <div className="py-14 text-center rounded-xl border border-dashed border-[#252B35] text-xs text-[#9CA3AF]">
                  Nenhum feedback registrado ainda para este filtro. Selecione um colaborador na aba <strong>Colaboradores</strong> para registrar o primeiro.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredHistory.map((fb) => {
                    const badge = getSignatureBadge(fb);
                    return (
                      <div
                        key={fb.id}
                        className="p-4 rounded-xl bg-[#11161D] hover:bg-[#161D27] border border-[#252B35] hover:border-[#3E4756] transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[#F5F7FA]">
                              {fb.employeeName}
                            </span>
                            {fb.employeeRole && (
                              <span className="text-[11px] text-[#9CA3AF]">• {fb.employeeRole}</span>
                            )}
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${badge.cls}`}>
                              {badge.label}
                            </span>
                            {fb.finalized && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-[#00C781]">
                                <Lock className="w-3 h-3" />
                                Finalizado
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#9CA3AF]">
                            <span className="inline-flex items-center gap-1 font-mono text-[#F5F7FA]">
                              <Calendar className="w-3 h-3 text-[#00C781]" />
                              {formatBrDate(fb.feedbackDate)}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <UserCheck className="w-3 h-3 text-[#FFC400]" />
                              Resp.: <strong className="text-[#F5F7FA]">{fb.responsibleName}</strong>
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono text-[10.5px]">
                              <Clock className="w-3 h-3" />
                              {formatBrDateTime(fb.createdAt)}
                            </span>
                          </div>

                          <p className="text-xs text-[#9CA3AF] line-clamp-2 leading-relaxed">
                            {fb.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(fb)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D1117] hover:bg-[#1B2330] border border-[#252B35] hover:border-[#00C781]/60 text-xs font-semibold text-[#F5F7FA] transition"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#00C781]" />
                            Abrir
                          </button>
                          <button
                            type="button"
                            onClick={() => printOrSaveFeedbackPdf(fb, storeName, storeCode)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D1117] hover:bg-[#1B2330] border border-[#252B35] hover:border-[#FFC400]/60 text-xs font-semibold text-[#FFC400] transition"
                            title="Gerar PDF ou imprimir este feedback"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            PDF
                          </button>
                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => handleDeleteFeedback(fb)}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[#0D1117] hover:bg-[#E31B23]/15 border border-[#252B35] hover:border-[#E31B23]/60 text-xs font-semibold text-[#9CA3AF] hover:text-[#FF5252] transition disabled:opacity-50"
                            title="Apagar este feedback"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TELA 4: VISUALIZAÇÃO COMPLETA DO REGISTRO + PDF/IMPRESSÃO */}
          {view === 'detail' && selectedFeedback && (
            <div className="space-y-5">
              {/* BARRA DE AÇÕES DO DOCUMENTO */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[#11161D] border border-[#252B35]">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-[#9CA3AF]">{selectedFeedback.id}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border ${getSignatureBadge(selectedFeedback).cls}`}
                    >
                      {getSignatureBadge(selectedFeedback).label}
                    </span>
                    {selectedFeedback.finalized && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-[#00C781]/10 text-[#00C781] border border-[#00C781]/30">
                        <Lock className="w-3 h-3" />
                        Protegido contra alterações
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Criado por <strong className="text-[#F5F7FA] font-mono">{selectedFeedback.createdByEmail}</strong> em{' '}
                    <span className="font-mono">{formatBrDateTime(selectedFeedback.createdAt)}</span>
                    {selectedFeedback.updatedAt && selectedFeedback.updatedAt !== selectedFeedback.createdAt && (
                      <>
                        {' '}• Atualizado em <span className="font-mono">{formatBrDateTime(selectedFeedback.updatedAt)}</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => printOrSaveFeedbackPdf(selectedFeedback, storeName, storeCode)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FFC400]/15 hover:bg-[#FFC400]/25 border border-[#FFC400]/40 text-[#FFC400] text-xs font-bold transition"
                  >
                    <FileDown className="w-4 h-4" />
                    Gerar PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => printOrSaveFeedbackPdf(selectedFeedback, storeName, storeCode)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E31B23] hover:bg-[#B91C1C] text-white text-xs font-semibold transition"
                  >
                    <Printer className="w-4 h-4" />
                    Imprimir Documento
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleDeleteFeedback(selectedFeedback)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0D1117] hover:bg-[#E31B23]/15 border border-[#252B35] hover:border-[#E31B23]/60 text-[#9CA3AF] hover:text-[#FF5252] text-xs font-semibold transition disabled:opacity-50"
                    title="Apagar este registro de feedback"
                  >
                    <Trash2 className="w-4 h-4" />
                    Apagar
                  </button>
                </div>
              </div>

              {/* DADOS DO REGISTRO */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-xl bg-[#11161D] border border-[#252B35] text-xs">
                <div>
                  <span className="text-[10.5px] text-[#9CA3AF] uppercase block">Colaborador</span>
                  <strong className="text-[#F5F7FA] mt-0.5 block">{selectedFeedback.employeeName}</strong>
                </div>
                <div>
                  <span className="text-[10.5px] text-[#9CA3AF] uppercase block">Cargo / Função</span>
                  <strong className="text-[#F5F7FA] mt-0.5 block">{selectedFeedback.employeeRole || 'Colaborador'}</strong>
                </div>
                <div>
                  <span className="text-[10.5px] text-[#9CA3AF] uppercase block">Data do Feedback</span>
                  <strong className="text-[#F5F7FA] font-mono mt-0.5 block">
                    {formatBrDate(selectedFeedback.feedbackDate)}
                  </strong>
                </div>
                <div>
                  <span className="text-[10.5px] text-[#9CA3AF] uppercase block">Responsável</span>
                  <strong className="text-[#F5F7FA] mt-0.5 block">{selectedFeedback.responsibleName}</strong>
                </div>
              </div>

              {/* DESCRIÇÃO */}
              <div className="rounded-xl bg-[#11161D] border border-[#252B35] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-[#252B35] text-xs font-semibold text-[#F5F7FA] uppercase tracking-wider bg-[#0B0F15]">
                  Descrição do Feedback
                </div>
                <div className="p-4 text-xs text-[#E5E7EB] whitespace-pre-wrap leading-relaxed">
                  {selectedFeedback.description}
                </div>
              </div>

              {/* OBSERVAÇÕES ADICIONAIS */}
              {selectedFeedback.additionalNotes && (
                <div className="rounded-xl bg-[#11161D] border border-[#252B35] overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#252B35] text-xs font-semibold text-[#F5F7FA] uppercase tracking-wider bg-[#0B0F15]">
                    Observações Adicionais
                  </div>
                  <div className="p-4 text-xs text-[#E5E7EB] whitespace-pre-wrap leading-relaxed">
                    {selectedFeedback.additionalNotes}
                  </div>
                </div>
              )}

              {/* ASSINATURAS DIGITAIS (VISUALIZAÇÃO OU COMPLEMENTO SE PENDENTE) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {selectedFeedback.employeeSignature ? (
                  <div className="rounded-xl bg-[#11161D] border border-[#00C781]/35 p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#F5F7FA]">
                      <span className="uppercase tracking-wide">Assinatura do Colaborador</span>
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-[#00C781]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Registrada
                      </span>
                    </div>
                    <div className="bg-white rounded-lg p-2 border border-[#252B35] flex items-center justify-center h-[145px]">
                      <img
                        src={selectedFeedback.employeeSignature}
                        alt="Assinatura do Colaborador"
                        className="max-h-[130px] max-w-full object-contain"
                      />
                    </div>
                    <p className="text-[11px] text-[#9CA3AF] text-center">{selectedFeedback.employeeName}</p>
                  </div>
                ) : (
                  <SignaturePad
                    label="Assinatura do Colaborador (Pendente)"
                    subtitle={selectedFeedback.employeeName}
                    value={pendingEmpSig}
                    onChange={setPendingEmpSig}
                    disabled={selectedFeedback.finalized}
                  />
                )}

                {selectedFeedback.managerSignature ? (
                  <div className="rounded-xl bg-[#11161D] border border-[#00C781]/35 p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#F5F7FA]">
                      <span className="uppercase tracking-wide">Assinatura do Responsável</span>
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-[#00C781]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Registrada
                      </span>
                    </div>
                    <div className="bg-white rounded-lg p-2 border border-[#252B35] flex items-center justify-center h-[145px]">
                      <img
                        src={selectedFeedback.managerSignature}
                        alt="Assinatura do Responsável"
                        className="max-h-[130px] max-w-full object-contain"
                      />
                    </div>
                    <p className="text-[11px] text-[#9CA3AF] text-center">{selectedFeedback.responsibleName}</p>
                  </div>
                ) : (
                  <SignaturePad
                    label="Assinatura do Responsável (Pendente)"
                    subtitle={selectedFeedback.responsibleName}
                    value={pendingMgrSig}
                    onChange={setPendingMgrSig}
                    disabled={selectedFeedback.finalized}
                  />
                )}
              </div>

              {!selectedFeedback.finalized && (
                <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#252B35]">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleCompleteSignatures}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#00C781] hover:bg-[#00A86B] text-[#050608] text-xs font-bold rounded-xl transition disabled:opacity-50"
                  >
                    <PenTool className="w-4 h-4" />
                    {isSaving ? 'Salvando Assinatura...' : 'Salvar Assinatura Pendente'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
