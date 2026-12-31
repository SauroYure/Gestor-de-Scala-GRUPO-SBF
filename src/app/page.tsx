'use client';

import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
  AuthUser,
  EmployeeInfo,
  DepartmentInfo,
  StoreInfo,
  ShiftEntry,
  ShiftStatus,
  CLTComplianceReport,
  SHIFT_LABELS,
  classifyShiftPeriod,
  classifyShiftPeriodForDay
} from '@/lib/types';
import ScheduleGrid from '@/components/ScheduleGrid';
import EmployeeManagerModal from '@/components/EmployeeManagerModal';
import StoreSelectorModal from '@/components/StoreSelectorModal';
import LoginScreen from '@/components/LoginScreen';
import AccessManagerModal from '@/components/AccessManagerModal';
import TeamManagerModal from '@/components/TeamManagerModal';
import CopyWeekModal from '@/components/CopyWeekModal';
import AdminDataModal from '@/components/AdminDataModal';
import FloorPlanOrganizerModal from '@/components/FloorPlanOrganizerModal';
import FeedbackModal from '@/components/FeedbackModal';
import DailySchedulePdfModal from '@/components/DailySchedulePdfModal';
import { getStoreClosedHoliday } from '@/lib/holidays';
import { authFetch, clearStoredAuthToken } from '@/lib/apiClient';
import {
  saveLocalShiftOverride,
  saveLocalBatchShifts,
  mergeShiftsWithLocalOverrides,
  replaceLocalEmployeeShifts,
  saveLocalEmployeeOverride,
  saveLocalEmployeesBatch,
  markLocalEmployeeDeleted,
  mergeEmployeesWithLocalOverrides,
  saveLocalDepartmentOverride,
  saveLocalDepartmentsBatch,
  mergeDepartmentsWithLocalOverrides,
  saveLocalStoreOverride,
  markLocalStoreDeleted,
  mergeStoresWithLocalOverrides,
  saveLocalViewState,
  loadLocalViewState,
  appendLocalAuditLog,
  saveLocalEmployeeOrder
} from '@/lib/localShiftStore';
import {
  Calendar,
  Sparkles,
  Printer,
  Download,
  Users,
  ShieldCheck,
  Search,
  ChevronLeft,
  ChevronRight,
  Clock,
  BookOpen,
  RefreshCw,
  Layers,
  UserPlus,
  Building2,
  ChevronDown,
  KeyRound,
  LogOut,
  Lock,
  UserCheck,
  Settings2,
  Copy,
  Sun,
  Moon,
  Database,
  MapPin,
  ArrowUpDown,
  MessageSquareText,
  CalendarDays
} from 'lucide-react';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

export default function HomePage() {
  const currentDate = new Date();
  const [selectedYear, setSelectedYear] = useState(currentDate.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(currentDate.getMonth() + 1);
  const [selectedDeptId, setSelectedDeptId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  // Estados de Autenticação & Permissão
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [isAccessModalOpen, setIsAccessModalOpen] = useState(false);
  const [isAdminDataModalOpen, setIsAdminDataModalOpen] = useState(false);
  const [isCopyWeekModalOpen, setIsCopyWeekModalOpen] = useState(false);
  const [isFloorPlanModalOpen, setIsFloorPlanModalOpen] = useState(false);
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [isDailyPdfModalOpen, setIsDailyPdfModalOpen] = useState(false);
  const [groupByShiftPeriod, setGroupByShiftPeriod] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('sbf_group_by_period_v1') === 'true';
    } catch {
      return false;
    }
  });

  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';

  // Estados Multi-Loja
  const [stores, setStores] = useState<StoreInfo[]>([]);
  const [selectedStoreId, setSelectedStoreId] = useState<string>('');
  const [isStoreModalOpen, setIsStoreModalOpen] = useState(false);

  // Verificar sessão autenticada ao abrir
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await authFetch('/api/auth/me');
        if (res.ok && active) {
          const data = await res.json();
          if (data.authenticated && data.user) {
            const user: AuthUser = data.user;
            const savedView = loadLocalViewState(user.email);
            if (savedView?.year && savedView.year >= 2020 && savedView.year <= 2100) {
              setSelectedYear(savedView.year);
            }
            if (savedView?.month && savedView.month >= 1 && savedView.month <= 12) {
              setSelectedMonth(savedView.month);
            }
            if (savedView?.departmentId) {
              setSelectedDeptId(savedView.departmentId);
            }
            setCurrentUser(user);
            if (user.role === 'STORE_USER' && user.storeId) {
              setSelectedStoreId(user.storeId);
            } else if (savedView?.storeId) {
              setSelectedStoreId(savedView.storeId);
            }
          }
        }
      } catch (err) {
        console.error('Erro ao verificar sessão:', err);
      } finally {
        if (active) setIsAuthChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleLoginSuccess = (user: AuthUser) => {
    setSessionNotice(null);
    const savedView = loadLocalViewState(user.email);
    setCurrentUser(user);
    setSearchQuery('');
    setFeedbackMessage(null);
    if (savedView?.year && savedView.year >= 2020 && savedView.year <= 2100) {
      setSelectedYear(savedView.year);
    }
    if (savedView?.month && savedView.month >= 1 && savedView.month <= 12) {
      setSelectedMonth(savedView.month);
    }
    if (user.role === 'STORE_USER' && user.storeId) {
      setSelectedStoreId(user.storeId);
      setSelectedDeptId(savedView?.departmentId || '');
    } else {
      setSelectedStoreId(savedView?.storeId || '');
      setSelectedDeptId(savedView?.departmentId || '');
    }
  };

  const handleLogout = async () => {
    clearStoredAuthToken();
    try {
      await authFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignora erro de rede ao sair
    }
    setCurrentUser(null);
    setSessionNotice(null);
    setStores([]);
    setSelectedStoreId('');
    setDepartments([]);
    setEmployees([]);
    setAllStoreEmployees([]);
    setShifts([]);
    setComplianceReport(null);
    setIsStoreModalOpen(false);
    setIsAccessModalOpen(false);
    setIsAdminDataModalOpen(false);
    setIsFeedbackModalOpen(false);
    setIsDailyPdfModalOpen(false);
    setIsEmployeeModalOpen(false);
  };

  // Estados Colaboradores, Times e Modais
  const [isEmployeeModalOpen, setIsEmployeeModalOpen] = useState(false);
  const [isTeamModalOpen, setIsTeamModalOpen] = useState(false);
  const [employeeToEdit, setEmployeeToEdit] = useState<EmployeeInfo | null>(null);

  const [employees, setEmployees] = useState<EmployeeInfo[]>([]);
  const [allStoreEmployees, setAllStoreEmployees] = useState<EmployeeInfo[]>([]);
  const [departments, setDepartments] = useState<DepartmentInfo[]>([]);
  const [shifts, setShifts] = useState<ShiftEntry[]>([]);
  const [complianceReport, setComplianceReport] = useState<CLTComplianceReport | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isGenerating, setIsGenerating] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Salvar automaticamente o contexto ativo (loja, time, mês e ano) para manter tudo igual ao recarregar (F5)
  useEffect(() => {
    if (!currentUser || !selectedStoreId) return;
    saveLocalViewState(currentUser.email, {
      storeId: selectedStoreId,
      departmentId: selectedDeptId,
      year: selectedYear,
      month: selectedMonth
    });
  }, [currentUser, selectedStoreId, selectedDeptId, selectedYear, selectedMonth]);

  // Loja Ativa Selecionada
  const activeStore = useMemo(() => {
    return stores.find((s) => s.id === selectedStoreId) || stores[0] || null;
  }, [stores, selectedStoreId]);

  // Time / Setor Ativo Selecionado (ex.: Calçados)
  const activeDepartment = useMemo(() => {
    if (!selectedDeptId) return null;
    return departments.find((d) => d.id === selectedDeptId) || null;
  }, [departments, selectedDeptId]);

  // Carregar Lojas do Grupo SBF (restrito à loja do usuário se não for Programador)
  const loadStores = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await authFetch('/api/stores');
      if (res.status === 401) {
        clearStoredAuthToken();
        setSessionNotice('Sua sessão expirou. Faça login novamente.');
        setCurrentUser(null);
        setIsLoading(false);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        const serverStores: StoreInfo[] = data.stores || [];
        const serverEmployeeIds: Record<string, string[]> | undefined = data.storeEmployeeIds;
        const storeList: StoreInfo[] =
          data.cloudPersistent || currentUser.role !== 'SUPER_ADMIN'
            ? serverStores
            : mergeStoresWithLocalOverrides(serverStores, serverEmployeeIds);
        setStores(storeList);
        if (currentUser.role === 'STORE_USER' && currentUser.storeId) {
          setSelectedStoreId(currentUser.storeId);
        } else if (storeList.length > 0) {
          setSelectedStoreId((prev) =>
            prev && storeList.some((s) => s.id === prev) ? prev : storeList[0].id
          );
        } else {
          setIsLoading(false);
        }
      } else {
        setFeedbackMessage({ type: 'error', text: 'Erro ao carregar as lojas. Tente atualizar a página.' });
        setIsLoading(false);
      }
    } catch (err) {
      console.error('Erro ao carregar lojas:', err);
      setFeedbackMessage({ type: 'error', text: 'Falha de conexão ao carregar as lojas.' });
      setIsLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (currentUser) {
      loadStores();
    }
  }, [currentUser, loadStores]);

  // Carregar departamentos da loja selecionada
  const loadDepartments = useCallback(async (storeId?: string) => {
    if (!currentUser) return;
    try {
      const query = storeId ? `?storeId=${encodeURIComponent(storeId)}` : '';
      const res = await authFetch(`/api/departments${query}`);
      if (res.status === 401) {
        clearStoredAuthToken();
        setSessionNotice('Sua sessão expirou. Faça login novamente.');
        setCurrentUser(null);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        const serverDepts: DepartmentInfo[] = data.departments || [];
        const resolvedDepts =
          data.cloudPersistent || !storeId
            ? serverDepts
            : mergeDepartmentsWithLocalOverrides(storeId, serverDepts);
        setDepartments(resolvedDepts);
        setSelectedDeptId((prev) =>
          prev && resolvedDepts.length > 0 && !resolvedDepts.some((d) => d.id === prev) ? '' : prev
        );
      }
    } catch (err) {
      console.error('Erro ao carregar departamentos:', err);
    }
  }, [currentUser]);

  useEffect(() => {
    if (currentUser && selectedStoreId) {
      loadDepartments(selectedStoreId);
    }
  }, [currentUser, selectedStoreId, loadDepartments]);

  // Carregar dados de Escala e Colaboradores da Loja em uma única requisição rápida
  const loadScheduleData = useCallback(async () => {
    if (!currentUser || !selectedStoreId) return;
    setIsLoading(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
      const queryParams = new URLSearchParams({
        year: String(selectedYear),
        month: String(selectedMonth)
      });
      if (selectedStoreId) {
        queryParams.set('storeId', selectedStoreId);
      }
      if (selectedDeptId) {
        queryParams.set('departmentId', selectedDeptId);
      }

      const scheduleRes = await authFetch(`/api/schedule?${queryParams.toString()}`, {
        signal: controller.signal
      });
      if (scheduleRes.status === 401) {
        clearStoredAuthToken();
        setSessionNotice('Sua sessão expirou. Faça login novamente.');
        setCurrentUser(null);
        return;
      }
      if (scheduleRes.ok) {
        const data = await scheduleRes.json();
        const serverEmps: EmployeeInfo[] = data.employees || [];
        const serverAllEmps: EmployeeInfo[] = data.allStoreEmployees || serverEmps;
        const resolvedAllEmps = data.cloudPersistent
          ? serverAllEmps
          : mergeEmployeesWithLocalOverrides(selectedStoreId, serverAllEmps);
        const resolvedEmps = data.cloudPersistent
          ? serverEmps
          : mergeEmployeesWithLocalOverrides(
            selectedStoreId,
            serverAllEmps,
            selectedDeptId || undefined
          );
        const serverShifts: ShiftEntry[] = data.shifts || [];
        const allowedEmpIds = new Set(resolvedEmps.map((e) => e.id));
        const resolvedShifts = data.cloudPersistent
          ? serverShifts
          : mergeShiftsWithLocalOverrides(
            selectedStoreId,
            selectedYear,
            selectedMonth,
            serverShifts,
            allowedEmpIds
          );
        setEmployees(resolvedEmps);
        setAllStoreEmployees(resolvedAllEmps);
        setStores((prev) =>
          prev.map((st) =>
            st.id === selectedStoreId
              ? { ...st, employeesCount: resolvedAllEmps.length }
              : st
          )
        );
        setShifts(resolvedShifts);
        setComplianceReport(data.complianceReport || null);
      } else {
        const errData = await scheduleRes.json().catch(() => ({}));
        setFeedbackMessage({
          type: 'error',
          text: errData.error || `Erro ${scheduleRes.status} ao carregar a escala da loja.`
        });
      }
    } catch (err: any) {
      console.error('Erro ao buscar dados:', err);
      setFeedbackMessage({
        type: 'error',
        text:
          err?.name === 'AbortError'
            ? 'O servidor demorou para responder. Clique no botão de atualizar para tentar novamente.'
            : 'Não foi possível carregar os dados da escala.'
      });
    } finally {
      clearTimeout(timeoutId);
      setIsLoading(false);
    }
  }, [currentUser, selectedYear, selectedMonth, selectedStoreId, selectedDeptId]);

  useEffect(() => {
    if (currentUser && selectedStoreId) {
      loadScheduleData();
    }
  }, [currentUser, selectedYear, selectedMonth, selectedStoreId, selectedDeptId, loadScheduleData]);

  const handleOpenCreateEmployee = () => {
    setEmployeeToEdit(null);
    setIsEmployeeModalOpen(true);
  };

  const handleOpenEditEmployee = (emp: EmployeeInfo) => {
    setEmployeeToEdit(emp);
    setIsEmployeeModalOpen(true);
  };

  // Reordenar sequência dos colaboradores na tabela (arrastar ou botões ↑/↓) e salvar permanentemente
  const handleReorderEmployees = useCallback(
    async (sourceEmployeeId: string, targetEmployeeId: string) => {
      if (!sourceEmployeeId || !targetEmployeeId || sourceEmployeeId === targetEmployeeId) return;

      const baseAll = allStoreEmployees.length > 0 ? [...allStoreEmployees] : [...employees];
      const srcIdx = baseAll.findIndex((e) => e.id === sourceEmployeeId);
      const tgtIdx = baseAll.findIndex((e) => e.id === targetEmployeeId);
      if (srcIdx === -1 || tgtIdx === -1) return;

      const [moved] = baseAll.splice(srcIdx, 1);
      baseAll.splice(tgtIdx, 0, moved);

      const reorderedAll = baseAll.map((emp, idx) => ({ ...emp, displayOrder: idx }));
      const orderedIds = reorderedAll.map((e) => e.id);

      setAllStoreEmployees(reorderedAll);
      setEmployees(
        selectedDeptId
          ? reorderedAll.filter((e) => e.departmentId === selectedDeptId)
          : reorderedAll
      );

      if (selectedStoreId) {
        saveLocalEmployeeOrder(selectedStoreId, orderedIds);
        saveLocalEmployeesBatch(selectedStoreId, reorderedAll);
      }

      try {
        const res = await authFetch('/api/employees/reorder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            storeId: selectedStoreId || undefined,
            orderedIds
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.auditLog) appendLocalAuditLog(data.auditLog);
        } else {
          const errData = await res.json().catch(() => ({}));
          setFeedbackMessage({
            type: 'error',
            text: errData.error || 'Não foi possível salvar a nova ordem no banco de dados.'
          });
        }
      } catch (err) {
        console.error('Erro ao persistir ordem dos colaboradores:', err);
        setFeedbackMessage({
          type: 'error',
          text: 'Erro de conexão ao salvar a ordem dos colaboradores.'
        });
      }
    },
    [allStoreEmployees, employees, selectedDeptId, selectedStoreId]
  );

  // Gerar escala automática exclusiva 5x2 CLT
  const handleGenerateSchedule = async () => {
    setIsGenerating(true);
    setFeedbackMessage(null);
    try {
      const res = await authFetch('/api/schedule/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year: selectedYear,
          month: selectedMonth,
          storeId: selectedStoreId || undefined,
          departmentId: selectedDeptId || undefined,
          clientEmployees: employees,
          clientShifts: shifts
        })
      });

      const data = await res.json();
      if (res.ok) {
        const generatedShifts: ShiftEntry[] = data.shifts || [];
        setShifts(generatedShifts);
        if (selectedStoreId) {
          saveLocalBatchShifts(selectedStoreId, selectedYear, selectedMonth, generatedShifts);
        }
        if (data.auditLog) {
          appendLocalAuditLog(data.auditLog);
        }
        setComplianceReport(data.complianceReport || null);
        setFeedbackMessage({
          type: 'success',
          text: activeDepartment
            ? `Escala 5x2 do time "${activeDepartment.name}" (${activeStore?.name || 'SBF'}) gerada com 100% de conformidade CLT!`
            : `Escala 5x2 da loja "${activeStore?.name || 'SBF'}" gerada com 100% de conformidade CLT!`
        });
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'Erro ao gerar escala.' });
      }
    } catch (err) {
      console.error(err);
      setFeedbackMessage({ type: 'error', text: 'Erro ao processar a geração da escala.' });
    } finally {
      setIsGenerating(false);
    }
  };

  // Atualizar turno individual, jornada/setor do dia ou período (Férias, Atestado, Afastamento)
  const handleUpdateShift = async (
    employeeId: string,
    date: string,
    newStatus: ShiftStatus,
    notes?: string | null,
    range?: { startDate: string; endDate: string },
    customHours?: {
      entryTime?: string | null;
      breakTime?: string | null;
      exitTime?: string | null;
      workSector?: string | null;
    }
  ) => {
    try {
      const res = await authFetch('/api/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId,
          date,
          startDate: range?.startDate,
          endDate: range?.endDate,
          status: newStatus,
          notes: notes || undefined,
          entryTime: customHours?.entryTime ?? undefined,
          breakTime: customHours?.breakTime ?? undefined,
          exitTime: customHours?.exitTime ?? undefined,
          workSector: customHours?.workSector ?? undefined,
          year: selectedYear,
          month: selectedMonth,
          storeId: selectedStoreId || undefined,
          departmentId: selectedDeptId || undefined
        })
      });

      if (res.ok) {
        const data = await res.json();
        if (data.auditLog) {
          appendLocalAuditLog(data.auditLog);
        }
        const savedShifts: ShiftEntry[] =
          Array.isArray(data.updatedShifts) && data.updatedShifts.length > 0
            ? data.updatedShifts
            : [
              data.shift || {
                employeeId,
                date,
                status: newStatus,
                notes: notes || null,
                entryTime: customHours?.entryTime ?? null,
                breakTime: customHours?.breakTime ?? null,
                exitTime: customHours?.exitTime ?? null,
                workSector: customHours?.workSector ?? null
              }
            ];

        // Persistir todos os dias salvos no armazenamento local (agrupados por mês/ano)
        if (selectedStoreId) {
          const byMonth = new Map<string, ShiftEntry[]>();
          for (const s of savedShifts) {
            const mk = s.date.slice(0, 7);
            if (!byMonth.has(mk)) byMonth.set(mk, []);
            byMonth.get(mk)!.push(s);
          }
          for (const [mk, entries] of byMonth.entries()) {
            const [yStr, mStr] = mk.split('-');
            const yNum = Number(yStr);
            const mNum = Number(mStr);
            if (entries.length === 1) {
              saveLocalShiftOverride(selectedStoreId, yNum, mNum, entries[0]);
            } else {
              saveLocalBatchShifts(selectedStoreId, yNum, mNum, entries);
            }
          }
        }

        // Atualizar estado React apenas com as datas pertencentes ao mês ativo exibido
        const activeMonthPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-`;
        const activeMonthUpdates = savedShifts.filter((s) => s.date.startsWith(activeMonthPrefix));

        if (activeMonthUpdates.length > 0) {
          setShifts((prev) => {
            const next = [...prev];
            for (const updated of activeMonthUpdates) {
              const idx = next.findIndex(
                (s) => s.employeeId === updated.employeeId && s.date === updated.date
              );
              if (idx >= 0) {
                next[idx] = updated;
              } else {
                next.push(updated);
              }
            }
            return next;
          });
        }

        if (data.complianceReport) {
          setComplianceReport(data.complianceReport);
        }

        const formatBrDate = (iso: string) => {
          const [y, m, d] = iso.split('-');
          return `${d}/${m}/${y}`;
        };

        const hasCustomDayHours = Boolean(
          customHours?.entryTime || customHours?.breakTime || customHours?.exitTime
        );
        const hasCustomDaySector = Boolean(customHours?.workSector);
        const successText =
          range && savedShifts.length > 1
            ? `${SHIFT_LABELS[newStatus]?.label || newStatus} aplicada de ${formatBrDate(range.startDate)} até ${formatBrDate(range.endDate)} (${savedShifts.length} dias)!`
            : hasCustomDayHours || hasCustomDaySector
              ? `Turno do dia ${formatBrDate(date)} atualizado${hasCustomDayHours ? ` (${customHours?.entryTime || ''} às ${customHours?.exitTime || ''})` : ''}${hasCustomDaySector ? ` • ${customHours?.workSector}` : ''}!`
              : 'Alteração de folga/turno salva com sucesso!';

        setFeedbackMessage({
          type: 'success',
          text: successText
        });
        setTimeout(() => {
          setFeedbackMessage((curr) => (curr?.text === successText ? null : curr));
        }, 3500);
      } else {
        const errData = await res.json().catch(() => ({}));
        setFeedbackMessage({
          type: 'error',
          text: errData.error || 'Não foi possível salvar a alteração.'
        });
      }
    } catch (err) {
      console.error('Erro ao atualizar turno:', err);
      setFeedbackMessage({
        type: 'error',
        text: 'Erro de conexão ao salvar a alteração no banco de dados. Tente novamente.'
      });
    }
  };

  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedMonth(12);
      setSelectedYear((y) => y - 1);
    } else {
      setSelectedMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedMonth(1);
      setSelectedYear((y) => y + 1);
    } else {
      setSelectedMonth((m) => m + 1);
    }
  };

  // Exportar para CSV altamente estruturado e compatível com Excel (BOM UTF-8, ponto-e-vírgula e metadados oficiais)
  const handleExportCSV = () => {
    if (filteredEmployees.length === 0) return;

    const daysInMonth = new Date(selectedYear, selectedMonth, 0).getDate();
    const storeName = activeStore?.name || 'Centauro - Loja Padrão';
    const storeCode = activeStore?.code || 'CE-0056';
    const monthName = MONTH_NAMES[selectedMonth - 1];
    const nowStr = format(new Date(), 'dd/MM/yyyy HH:mm', { locale: ptBR });

    // Mapeamento de turnos para consulta rápida
    const shiftLookup = new Map<string, ShiftEntry>();
    shifts.forEach((s) => {
      shiftLookup.set(`${s.employeeId}_${s.date}`, s);
    });

    const csvLines: string[] = [];

    // Helper para escapar células CSV
    const escapeCsv = (val: string | number | undefined | null) => {
      if (val === undefined || val === null) return '""';
      const str = String(val);
      if (str.includes(';') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return `"${str}"`;
    };

    // 1. CABEÇALHO EXECUTIVO E IDENTIFICAÇÃO OFICIAL CLT
    csvLines.push([
      escapeCsv('GRUPO SBF — QUADRO MENSAL DE ESCALA E REVEZAMENTO CLT'),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv('')
    ].join(';'));

    csvLines.push([
      escapeCsv('Unidade / Filial:'),
      escapeCsv(`${storeName} (${storeCode})`),
      escapeCsv('Mês de Referência:'),
      escapeCsv(`${monthName} / ${selectedYear}`),
      escapeCsv('Data de Emissão:'),
      escapeCsv(nowStr),
      escapeCsv('Conformidade: Artigos 67/71 e 74 § 2º da CLT - Portaria MTP 671')
    ].join(';'));

    csvLines.push([
      escapeCsv('Total de Colaboradores:'),
      escapeCsv(filteredEmployees.length),
      escapeCsv('Time / Setor:'),
      escapeCsv(activeDepartment ? `${activeDepartment.name}${activeDepartment.leaderName ? ` (Liderança: ${activeDepartment.leaderName})` : ''}` : 'Todos os Times da Loja'),
      escapeCsv('Regime Aplicado:'),
      escapeCsv('Escala 5x2 (5 dias de trabalho x 2 folgas semanais)'),
      escapeCsv('')
    ].join(';'));

    // Linha em branco separadora
    csvLines.push('');

    // 2. CABEÇALHO DAS COLUNAS COM DIAS E DIAS DA SEMANA
    const weekdayAbbr = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const dayHeaders = Array.from({ length: daysInMonth }, (_, i) => {
      const dayNum = i + 1;
      const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const d = new Date(selectedYear, selectedMonth - 1, dayNum);
      const wDay = weekdayAbbr[d.getDay()];
      const closedHoliday = getStoreClosedHoliday(dateStr);
      return closedHoliday
        ? `Dia ${String(dayNum).padStart(2, '0')} (${wDay}) [${closedHoliday.shortLabel} - Fechada]`
        : `Dia ${String(dayNum).padStart(2, '0')} (${wDay})`;
    });

    const tableHeaders = [
      'Matrícula',
      'Colaborador',
      'Loja / Filial',
      'Departamento / Setor',
      'Cargo / Função',
      'Lugar / Posto na Loja',
      'Regime',
      'Entrada',
      'Intervalo',
      'Saída',
      ...dayHeaders,
      'Dias Trab.',
      'Folgas Sem. (FSR)',
      'Folgas Dom. (FD)',
      'Total Folgas',
      'Férias / Atest. / Afast.'
    ];
    csvLines.push(tableHeaders.map(escapeCsv).join(';'));

    // Contadores diários para as linhas de cobertura no rodapé da tabela
    const dailyCoverageCounts = new Array(daysInMonth).fill(0);
    const dailyAberturaCounts = new Array(daysInMonth).fill(0);
    const dailyFechamentoCounts = new Array(daysInMonth).fill(0);

    // 3. LINHAS DOS COLABORADORES
    filteredEmployees.forEach((emp) => {
      const dept = departments.find((d) => d.id === emp.departmentId)?.name || 'Geral / Operação';
      const empEntry = emp.entryTime || '08:00';
      const empBreak = emp.breakTime || '12:00 - 13:00';
      const empExit = emp.exitTime || '17:48';

      let workCount = 0;
      let weekdayOffCount = 0;
      let sundayOffCount = 0;
      let leaveCount = 0;

      const rowCols: string[] = [
        escapeCsv(emp.matricula),
        escapeCsv(emp.name),
        escapeCsv(storeCode),
        escapeCsv(dept),
        escapeCsv(emp.role || 'Colaborador'),
        escapeCsv(emp.workSector || '-'),
        escapeCsv('5x2'),
        escapeCsv(empEntry),
        escapeCsv(empBreak),
        escapeCsv(empExit)
      ];

      for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
        const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
        const dayDate = new Date(selectedYear, selectedMonth - 1, dayNum);
        const isSun = dayDate.getDay() === 0;
        const shiftEntry = shiftLookup.get(`${emp.id}_${dateStr}`);
        const status = shiftEntry?.status || 'TRABALHO';

        const isAbertura = classifyShiftPeriodForDay(emp, shiftEntry) === 'abertura';
        const customParts: string[] = [];
        if (shiftEntry?.entryTime || shiftEntry?.exitTime) {
          customParts.push(`${shiftEntry?.entryTime || empEntry}-${shiftEntry?.exitTime || empExit}`);
        }
        if (shiftEntry?.workSector) {
          customParts.push(shiftEntry.workSector);
        }
        const customRangeTag = customParts.length > 0 ? ` (${customParts.join(' | ')})` : '';
        if (status === 'TRABALHO') {
          workCount++;
          dailyCoverageCounts[dayNum - 1]++;
          if (isAbertura) dailyAberturaCounts[dayNum - 1]++;
          else dailyFechamentoCounts[dayNum - 1]++;
          rowCols.push(escapeCsv(`T${customRangeTag}`));
        } else if (status === 'FOLGA_DOMINGO') {
          sundayOffCount++;
          rowCols.push(escapeCsv('FD'));
        } else if (status === 'FOLGA') {
          if (isSun) {
            sundayOffCount++;
            rowCols.push(escapeCsv('FD'));
          } else {
            weekdayOffCount++;
            rowCols.push(escapeCsv('F'));
          }
        } else if (status === 'FERIAS') {
          leaveCount++;
          rowCols.push(escapeCsv('FE'));
        } else if (status === 'ATESTADO') {
          leaveCount++;
          rowCols.push(escapeCsv('A'));
        } else if (status === 'AFASTAMENTO') {
          leaveCount++;
          rowCols.push(escapeCsv('AF'));
        } else {
          workCount++;
          dailyCoverageCounts[dayNum - 1]++;
          if (isAbertura) dailyAberturaCounts[dayNum - 1]++;
          else dailyFechamentoCounts[dayNum - 1]++;
          rowCols.push(escapeCsv('T'));
        }
      }

      const totalOff = weekdayOffCount + sundayOffCount;
      rowCols.push(
        escapeCsv(workCount),
        escapeCsv(weekdayOffCount),
        escapeCsv(sundayOffCount),
        escapeCsv(totalOff),
        escapeCsv(leaveCount)
      );

      csvLines.push(rowCols.join(';'));
    });

    // 4. LINHA DE TOTAIS E COBERTURA OPERACIONAL
    const coverageRow = [
      escapeCsv('COBERTURA DIÁRIA'),
      escapeCsv('Total de Colaboradores em Trabalho (T)'),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      ...dailyCoverageCounts.map((cnt, idx) => {
        const dayNum = idx + 1;
        const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
        const closedHoliday = getStoreClosedHoliday(dateStr);
        return escapeCsv(closedHoliday && cnt === 0 ? 'FECHADA' : cnt);
      }),
      escapeCsv(dailyCoverageCounts.reduce((a, b) => a + b, 0)),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv('')
    ];
    csvLines.push(coverageRow.join(';'));

    const aberturaRow = [
      escapeCsv('ABERTURA'),
      escapeCsv('Colaboradores em Abertura'),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      ...dailyAberturaCounts.map((cnt) => escapeCsv(cnt)),
      escapeCsv(dailyAberturaCounts.reduce((a, b) => a + b, 0)),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv('')
    ];
    csvLines.push(aberturaRow.join(';'));

    const fechamentoRow = [
      escapeCsv('FECHAMENTO'),
      escapeCsv('Colaboradores em Fechamento'),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      ...dailyFechamentoCounts.map((cnt) => escapeCsv(cnt)),
      escapeCsv(dailyFechamentoCounts.reduce((a, b) => a + b, 0)),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv(''),
      escapeCsv('')
    ];
    csvLines.push(fechamentoRow.join(';'));

    // Linha em branco separadora
    csvLines.push('');

    // 5. LEGENDA OFICIAL DOS CÓDIGOS CLT
    csvLines.push([escapeCsv('LEGENDA DE CÓDIGOS DA ESCALA:'), escapeCsv(''), escapeCsv('')].join(';'));
    csvLines.push([escapeCsv('Código'), escapeCsv('Significado'), escapeCsv('Descrição Trabalhista')].join(';'));
    csvLines.push([escapeCsv('T'), escapeCsv('Trabalho Regular'), escapeCsv('Cumprimento de jornada contratual diária')].join(';'));
    csvLines.push([escapeCsv('F'), escapeCsv('Folga Semanal Remunerada (FSR)'), escapeCsv('Descanso semanal remunerado em dia útil (Art. 67 CLT)')].join(';'));
    csvLines.push([escapeCsv('FD'), escapeCsv('Folga Dominical (DSR Domingo)'), escapeCsv('Repouso semanal remunerado em domingo (Obrigatório por revezamento)')].join(';'));
    csvLines.push([escapeCsv('FE'), escapeCsv('Férias'), escapeCsv('Afastamento regulamentar por período de férias')].join(';'));
    csvLines.push([escapeCsv('A'), escapeCsv('Atestado Médico / Licença'), escapeCsv('Ausência legalmente justificada')].join(';'));
    csvLines.push([escapeCsv('AF'), escapeCsv('Afastamento'), escapeCsv('Afastamento previdenciário, INSS ou licença prolongada')].join(';'));

    // Linha em branco
    csvLines.push('');

    // 6. CERTIFICAÇÃO LEGAL
    csvLines.push([escapeCsv('CERTIFICAÇÃO DE CONFORMIDADE TRABALHISTA CLT:'), escapeCsv('')].join(';'));
    csvLines.push([escapeCsv('1.'), escapeCsv('Escala estruturada com garantia de descanso de 24h consecutivas (Artigo 67 da CLT).')].join(';'));
    csvLines.push([escapeCsv('2.'), escapeCsv('Quadro de trabalho sujeito a afixação visível em loja conforme Artigo 74 § 2º da CLT.')].join(';'));
    csvLines.push([escapeCsv('3.'), escapeCsv('Respeito ao regime exclusivo 5x2: máximo de 5 dias contínuos de labor com 1 folga fixa semanal + 1 folga escolhida pela empresa.')].join(';'));
    csvLines.push([escapeCsv('4.'), escapeCsv('Abertura diária obrigatória de todas as lojas em todos os dias do ano, com fechamento exclusivo no Natal (25/12) e Ano Novo (01/01).')].join(';'));

    // GERAÇÃO DO ARQUIVO COM UTF-8 BOM E CRLF
    const csvBlob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const blobUrl = URL.createObjectURL(csvBlob);
    const link = document.createElement('a');
    link.href = blobUrl;
    const cleanStore = storeCode.replace(/[^a-zA-Z0-9_-]/g, '_');
    link.setAttribute('download', `Escala_${cleanStore}_${selectedYear}_${String(selectedMonth).padStart(2, '0')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(blobUrl);

    setFeedbackMessage({
      type: 'success',
      text: `Planilha CSV exportada com sucesso! Formatada para Excel com horários, dias da semana e cobertura diária.`
    });
  };

  // Exportar para PDF com layout oficial A4 Paisagem
  const handleExportPDF = () => {
    const storeSlug = activeStore ? `${activeStore.name}_${activeStore.code}`.replace(/[^a-zA-Z0-9_-]/g, '_') : 'SBF';
    const monthStr = String(selectedMonth).padStart(2, '0');
    const originalTitle = document.title;

    // Configura o título para que o diálogo "Salvar como PDF" sugira o nome correto
    document.title = `Escala_${storeSlug}_${selectedYear}_${monthStr}`;

    setFeedbackMessage({
      type: 'success',
      text: 'Preparando escala para impressão e exportação em PDF (A4 Paisagem)...'
    });

    setTimeout(() => {
      window.print();
      document.title = originalTitle;
    }, 200);
  };

  const filteredEmployees = useMemo(() => {
    let list = employees;
    if (selectedDeptId) {
      list = list.filter((e) => e.departmentId === selectedDeptId);
    }
    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.matricula.toLowerCase().includes(q) ||
        (e.role && e.role.toLowerCase().includes(q)) ||
        (e.workSector && e.workSector.toLowerCase().includes(q))
    );
  }, [employees, selectedDeptId, searchQuery]);

  const shiftPeriodCounts = useMemo(() => {
    let abertura = 0;
    let fechamento = 0;
    for (const emp of filteredEmployees) {
      if (classifyShiftPeriod(emp) === 'abertura') {
        abertura++;
      } else {
        fechamento++;
      }
    }
    return { abertura, fechamento };
  }, [filteredEmployees]);

  const stats = useMemo(() => {
    let totalTrab = 0;
    let totalFolga = 0;
    let totalDomFolga = 0;

    shifts.forEach((s) => {
      if (s.status === 'TRABALHO') totalTrab++;
      if (s.status === 'FOLGA') totalFolga++;
      if (s.status === 'FOLGA_DOMINGO') totalDomFolga++;
    });

    return { totalTrab, totalFolga, totalDomFolga };
  }, [shifts]);

  if (isAuthChecking) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center text-[#9CA3AF]">
        <RefreshCw className="w-8 h-8 animate-spin text-[#E31B23] mb-3" />
        <p className="text-sm font-medium">Verificando acesso...</p>
      </main>
    );
  }

  if (!currentUser) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} noticeMessage={sessionNotice} />;
  }

  return (
    <main className="max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-7">
      {/* HEADER DA APLICAÇÃO - SAAS CORPORATIVO PREMIUM GRUPO SBF */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-5 pb-6 border-b border-[#252B35] relative no-print">
        <div className="flex items-center gap-4">
          <div className="relative group flex-shrink-0">
            <img
              src="/logo-sbf.jpg"
              alt="Logo Grupo SBF"
              className="w-12 h-12 rounded-xl object-cover border border-[#252B35] shadow-sm group-hover:border-[#E31B23] transition-all"
            />
            <div
              className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-[#00C781] border-2 border-[#050608] rounded-full"
              title="Sistema GRUPO SBF Operacional"
            />
          </div>
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-heading font-bold tracking-tight text-[#F5F7FA] flex items-center gap-2">
                <span>Gestor de Escala CLT</span>
                <span className="text-[#00C781] font-heading font-bold">
                  GRUPO SBF
                </span>
              </h1>
              <div className="flex items-center gap-2">
                {isSuperAdmin ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/30">
                    Programador • Multi-Loja
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider bg-[#1683FF]/15 text-[#1683FF] border border-[#1683FF]/30">
                    Acesso Filial
                  </span>
                )}
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/30">
                  Escala 5x2 CLT
                </span>
              </div>
            </div>
            <p className="text-xs text-[#9CA3AF] mt-1 font-normal leading-relaxed">
              Logado como <strong className="text-[#F5F7FA] font-mono">{currentUser.email}</strong> • Arts. 67/71 CLT • Portaria 671 MTP
            </p>
          </div>
        </div>

        {/* SELETOR DE LOJA, ACESSOS (PROGRAMADOR), NAVEGAÇÃO DE MÊS & SAIR */}
        <div className="flex flex-wrap items-center gap-3">
          {/* LOJA ATIVA: SELETOR MULTI-LOJA APENAS PARA O PROGRAMADOR, FIXO PARA FILIAIS */}
          {isSuperAdmin ? (
            <button
              type="button"
              onClick={() => setIsStoreModalOpen(true)}
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[#0D1117] border border-[#252B35] hover:border-[#3E4756] hover:bg-[#11161D] transition shadow-sm group"
              title="Alternar entre Lojas ou Adicionar Filial"
            >
              <div className="w-8 h-8 rounded-lg bg-[#E31B23]/10 text-[#E31B23] flex items-center justify-center border border-[#E31B23]/25 group-hover:bg-[#E31B23]/20 transition flex-shrink-0">
                <Building2 className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#F5F7FA] group-hover:text-white transition max-w-[170px] truncate">
                    {activeStore?.name || 'Selecione a Loja'}
                  </span>
                  {activeStore?.brand && (
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold uppercase bg-[#E31B23]/15 text-[#E31B23] border border-[#E31B23]/30">
                      {activeStore.brand}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#9CA3AF] flex items-center gap-1 mt-0.5">
                  <span className="font-mono font-medium text-[#00C781]">{activeStore?.code || 'SBF'}</span>
                  <span>•</span>
                  <span className="group-hover:text-[#F5F7FA] transition">Trocar Loja</span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF] group-hover:translate-y-0.5 transition-transform" />
                </div>
              </div>
            </button>
          ) : (
            <div
              className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-[#0D1117] border border-[#252B35] shadow-sm"
              title="Acesso restrito a esta filial"
            >
              <div className="w-8 h-8 rounded-lg bg-[#1683FF]/10 text-[#1683FF] flex items-center justify-center border border-[#1683FF]/25 flex-shrink-0">
                <Building2 className="w-4 h-4" />
              </div>
              <div className="text-left">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-[#F5F7FA] max-w-[170px] truncate">
                    {activeStore?.name || currentUser.storeName || 'Filial'}
                  </span>
                  {activeStore?.brand && (
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold uppercase bg-[#E31B23]/15 text-[#E31B23] border border-[#E31B23]/30">
                      {activeStore.brand}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#9CA3AF] flex items-center gap-1 mt-0.5">
                  <span className="font-mono font-medium text-[#00C781]">{activeStore?.code || currentUser.storeCode}</span>
                  <span>•</span>
                  <Lock className="w-3 h-3 text-[#9CA3AF]" />
                  <span>Acesso Exclusivo</span>
                </div>
              </div>
            </div>
          )}

          {/* BOTÃO FEEDBACK (DISPONÍVEL NO MENU PRINCIPAL PARA LOJAS E PROGRAMADOR) */}
          <button
            type="button"
            onClick={() => setIsFeedbackModalOpen(true)}
            disabled={!selectedStoreId}
            className="flex items-center gap-2 px-3.5 py-3 rounded-xl bg-[#00C781]/10 border border-[#00C781]/40 hover:border-[#00C781] hover:bg-[#00C781]/20 text-[#00C781] text-xs font-semibold transition shadow-sm disabled:opacity-50"
            title="Registrar e consultar feedbacks de colaboradores com assinatura digital e PDF"
          >
            <MessageSquareText className="w-4 h-4" />
            <span>Feedback</span>
          </button>

          {/* BOTÕES EXCLUSIVOS DO PROGRAMADOR: DADOS & HISTÓRICO + ACESSOS */}
          {isSuperAdmin && (
            <>
              <button
                type="button"
                onClick={() => setIsAdminDataModalOpen(true)}
                className="flex items-center gap-2 px-3.5 py-3 rounded-xl bg-[#0D1117] border border-[#38BDF8]/35 hover:border-[#38BDF8] hover:bg-[#38BDF8]/10 text-[#38BDF8] text-xs font-semibold transition shadow-sm"
                title="Central de Dados, Histórico de Alterações e Backup Completo (Exclusivo Programador)"
              >
                <Database className="w-4 h-4" />
                <span>Dados & Histórico</span>
              </button>
              <button
                type="button"
                onClick={() => setIsAccessModalOpen(true)}
                className="flex items-center gap-2 px-3.5 py-3 rounded-xl bg-[#0D1117] border border-[#00C781]/35 hover:border-[#00C781] hover:bg-[#00C781]/10 text-[#00C781] text-xs font-semibold transition shadow-sm"
                title="Gerenciar e-mails e senhas de cada loja"
              >
                <KeyRound className="w-4 h-4" />
                <span>Acessos</span>
              </button>
            </>
          )}

          {/* NAVEGAÇÃO DE MÊS & ANO */}
          <div className="flex items-center gap-2 bg-[#0D1117] p-1.5 rounded-xl border border-[#252B35] shadow-sm">
            <button
              onClick={handlePrevMonth}
              className="p-2 rounded-lg hover:bg-[#11161D] hover:text-[#F5F7FA] text-[#9CA3AF] transition"
              title="Mês Anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 px-3">
              <Calendar className="w-4 h-4 text-[#E31B23]" />
              <span className="text-xs sm:text-sm font-heading font-bold text-[#F5F7FA] min-w-[140px] text-center tracking-wide">
                {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
              </span>
            </div>
            <button
              onClick={handleNextMonth}
              className="p-2 rounded-lg hover:bg-[#11161D] hover:text-[#F5F7FA] text-[#9CA3AF] transition"
              title="Próximo Mês"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* BOTÃO SAIR */}
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3.5 py-3 rounded-xl bg-[#0D1117] border border-[#252B35] hover:border-[#E31B23]/60 hover:text-[#FF5252] text-[#9CA3AF] text-xs font-semibold transition shadow-sm"
            title="Encerrar sessão e trocar de conta"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      {/* FEEDBACK BANNER */}
      {feedbackMessage && (
        <div
          className={`p-3.5 rounded-xl text-xs sm:text-sm font-medium border flex items-center justify-between transition-all no-print ${feedbackMessage.type === 'success'
            ? 'bg-[#00C781]/10 text-[#00C781] border-[#00C781]/30'
            : 'bg-[#E31B23]/10 text-[#FF5252] border-[#E31B23]/30'
            }`}
        >
          <span>{feedbackMessage.text}</span>
          <button
            onClick={() => setFeedbackMessage(null)}
            className="text-xs opacity-75 hover:opacity-100 uppercase tracking-wider font-bold ml-4"
          >
            Fechar
          </button>
        </div>
      )}

      {/* CARDS DE INDICADORES (SPACE GROTESK 700 / 32px) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        {/* CARD 1: EQUIPE ATIVA (COM CONTAGEM ABERTURA E FECHAMENTO) */}
        <div className="bg-[#0D1117] p-5 rounded-2xl border border-[#252B35] hover:border-[#3E4756] transition-all flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs text-[#9CA3AF] font-medium uppercase tracking-wider block">
              Equipe Ativa
            </span>
            <div className="text-3xl font-heading font-bold text-[#F5F7FA] mt-1 tracking-tight">
              {filteredEmployees.length}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#FFC400]/10 text-[#FFC400] border border-[#FFC400]/30"
                title="Colaboradores no turno de Abertura"
              >
                <Sun className="w-3 h-3" />
                Abertura: <strong className="font-mono">{shiftPeriodCounts.abertura}</strong>
              </span>
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#38BDF8]/10 text-[#38BDF8] border border-[#38BDF8]/30"
                title="Colaboradores no turno de Fechamento"
              >
                <Moon className="w-3 h-3" />
                Fechamento: <strong className="font-mono">{shiftPeriodCounts.fechamento}</strong>
              </span>
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#E31B23]/10 text-[#E31B23] border border-[#E31B23]/25 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </div>

        {/* CARD 2: REGIME 5x2 */}
        <div className="bg-[#0D1117] p-5 rounded-2xl border border-[#252B35] hover:border-[#00C781]/50 transition-all flex items-center justify-between">
          <div>
            <span className="text-xs text-[#9CA3AF] font-medium uppercase tracking-wider block">
              Regime da Escala
            </span>
            <div className="text-3xl font-heading font-bold text-[#00C781] mt-1 tracking-tight">
              5x2
            </div>
            <span className="text-xs text-[#00C781] font-medium mt-1 block">
              1 Fixa + 1 Empresa
            </span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#00C781]/10 text-[#00C781] border border-[#00C781]/25 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        {/* CARD 3: FOLGAS SEMANAIS */}
        <div className="bg-[#0D1117] p-5 rounded-2xl border border-[#252B35] hover:border-[#1683FF]/50 transition-all flex items-center justify-between">
          <div>
            <span className="text-xs text-[#9CA3AF] font-medium uppercase tracking-wider block">
              Folgas Semanais (FSR)
            </span>
            <div className="text-3xl font-heading font-bold text-[#1683FF] mt-1 tracking-tight">
              {stats.totalFolga}
            </div>
            <span className="text-xs text-[#9CA3AF] mt-1 block">Folgas em dias úteis</span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#1683FF]/10 text-[#1683FF] border border-[#1683FF]/25 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        {/* CARD 4: FOLGAS DOMINGO */}
        <div className="bg-[#0D1117] p-5 rounded-2xl border border-[#252B35] hover:border-[#FFC400]/50 transition-all flex items-center justify-between">
          <div>
            <span className="text-xs text-[#9CA3AF] font-medium uppercase tracking-wider block">
              Folgas de Domingo (FD)
            </span>
            <div className="text-3xl font-heading font-bold text-[#FFC400] mt-1 tracking-tight">
              {stats.totalDomFolga}
            </div>
            <span className="text-xs text-[#9CA3AF] mt-1 block">Descansos dominicais</span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#FFC400]/10 text-[#FFC400] border border-[#FFC400]/25 flex items-center justify-center">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* BARRA DE CONTROLE, BUSCA & AÇÕES */}
      <div className="space-y-3 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#0D1117] p-4 rounded-2xl border border-[#252B35] shadow-sm">
          {/* BUSCA DE COLABORADOR */}
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              placeholder="Buscar colaborador, cargo, setor ou matrícula..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#050608] text-[#F5F7FA] placeholder-[#9CA3AF]/60 border border-[#252B35] hover:border-[#3E4756] rounded-xl focus:outline-none focus:border-[#E31B23] transition"
            />
          </div>

          {/* BOTÕES DE AÇÃO: PRINCIPAL DESTACADO & SECUNDÁRIOS SÓBRIOS */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleOpenCreateEmployee}
              className="flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#F5F7FA] bg-[#11161D] hover:bg-[#151C26] border border-[#252B35] hover:border-[#E31B23]/60 rounded-xl transition"
              title="Cadastrar ou gerenciar colaboradores"
            >
              <UserPlus className="w-4 h-4 text-[#E31B23]" />
              + Colaborador
            </button>

            {/* BOTÃO ORGANIZAR LUGARES (MANHÃ & FECHAMENTO) */}
            <button
              type="button"
              onClick={() => setIsFloorPlanModalOpen(true)}
              disabled={isLoading || filteredEmployees.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#FFC400] bg-[#FFC400]/10 hover:bg-[#FFC400]/20 border border-[#FFC400]/35 hover:border-[#FFC400] rounded-xl transition disabled:opacity-50"
              title="Editar lugares e setores dos colaboradores na Manhã (Abertura) e no Fechamento"
            >
              <MapPin className="w-4 h-4 text-[#FFC400]" />
              <span>Lugares (Manhã / Fech.)</span>
            </button>

            {/* TOGGLE AGRUPAR TABELA POR MANHÃ / FECHAMENTO */}
            <button
              type="button"
              onClick={() => {
                setGroupByShiftPeriod((prev) => {
                  const next = !prev;
                  try {
                    window.localStorage.setItem('sbf_group_by_period_v1', String(next));
                  } catch {
                    // ignora
                  }
                  return next;
                });
              }}
              className={`flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-xl border transition ${groupByShiftPeriod
                  ? 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]'
                  : 'text-[#9CA3AF] hover:text-[#F5F7FA] bg-[#11161D] hover:bg-[#151C26] border-[#252B35]'
                }`}
              title="Separar e ordenar a tabela por Turno Manhã (Abertura) e Turno Fechamento"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>{groupByShiftPeriod ? 'Agrupado: Manhã / Fech.' : 'Agrupar Manhã / Fech.'}</span>
            </button>

            {/* BOTÃO COPIAR SEMANA */}
            <button
              type="button"
              onClick={() => setIsCopyWeekModalOpen(true)}
              disabled={isGenerating || isLoading || employees.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-[#F5F7FA] bg-[#11161D] hover:bg-[#151C26] border border-[#252B35] hover:border-[#1683FF]/60 rounded-xl transition disabled:opacity-50"
              title="Copiar o padrão de uma semana (Seg–Sex ou Seg–Dom) para as demais semanas do mês sem erros CLT"
            >
              <Copy className="w-3.5 h-3.5 text-[#1683FF]" />
              <span>Copiar Semana</span>
            </button>

            {/* BOTÃO PRINCIPAL: GERAR ESCALA */}
            <button
              type="button"
              onClick={handleGenerateSchedule}
              disabled={isGenerating || isLoading}
              className="flex items-center gap-2 px-5 py-2.5 bg-[#E31B23] hover:bg-[#B91C1C] text-white text-xs font-semibold rounded-xl transition-all shadow-sm hover:shadow-md active:scale-98 disabled:opacity-50 tracking-wide"
            >
              <Sparkles className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
              {isGenerating
                ? 'Gerando Escala...'
                : activeDepartment
                  ? `Gerar Escala 5x2 (${activeDepartment.name})`
                  : 'Gerar Escala 5x2'}
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-[#F5F7FA] bg-[#11161D] hover:bg-[#151C26] border border-[#252B35] hover:border-[#00C781]/50 rounded-xl transition shadow-sm group"
              title="Exportar planilha completa estruturada para Excel / CSV"
            >
              <Download className="w-3.5 h-3.5 text-[#00C781] group-hover:scale-110 transition-transform" />
              <span>Exportar CSV (Excel)</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDailyPdfModalOpen(true)}
              disabled={isLoading || employees.length === 0}
              className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-[#38BDF8] bg-[#38BDF8]/10 hover:bg-[#38BDF8]/20 border border-[#38BDF8]/40 hover:border-[#38BDF8] rounded-xl transition shadow-sm group disabled:opacity-50"
              title="Gerar PDF da Semana (Segunda a Domingo) ou da Escala Diária filtrada por time/setor"
            >
              <CalendarDays className="w-3.5 h-3.5 text-[#38BDF8] group-hover:scale-110 transition-transform" />
              <span>PDF Semana / Dia</span>
            </button>

            <button
              type="button"
              onClick={handleExportPDF}
              className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-[#F5F7FA] bg-[#11161D] hover:bg-[#151C26] border border-[#252B35] hover:border-[#FFC400]/50 rounded-xl transition shadow-sm group"
              title="Exportar ou salvar escala em PDF oficial A4 Paisagem (Quadro de Revezamento CLT)"
            >
              <Printer className="w-3.5 h-3.5 text-[#FFC400] group-hover:scale-110 transition-transform" />
              <span>Exportar PDF / Imprimir</span>
            </button>

            <button
              type="button"
              onClick={loadScheduleData}
              disabled={isLoading}
              className="p-2.5 text-[#9CA3AF] hover:text-[#F5F7FA] bg-[#11161D] hover:bg-[#151C26] border border-[#252B35] rounded-xl transition"
              title="Recarregar dados"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* FILTRO RÁPIDO: TIMES / SETORES DE ESCALA */}
        <div className="space-y-2.5">
          {departments.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
              <span className="text-[#9CA3AF] font-semibold uppercase tracking-wider text-[10px] flex items-center gap-1.5 pl-1 flex-shrink-0">
                <Layers className="w-3.5 h-3.5 text-[#E31B23]" />
                Times:
              </span>
              <button
                type="button"
                onClick={() => setSelectedDeptId('')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 flex-shrink-0 border ${selectedDeptId === ''
                  ? 'bg-[#E31B23] text-white border-[#E31B23] shadow-sm'
                  : 'bg-[#0D1117] text-[#9CA3AF] hover:text-[#F5F7FA] border-[#252B35] hover:border-[#3E4756]'
                  }`}
              >
                Todos os Times
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${selectedDeptId === '' ? 'bg-black/30' : 'bg-[#11161D]'}`}>
                  {allStoreEmployees.length || employees.length}
                </span>
              </button>
              {departments.map((dept) => {
                const count = allStoreEmployees.filter((e) => e.departmentId === dept.id).length;
                const isSelected = selectedDeptId === dept.id;
                const isCalcados = dept.name.toLowerCase().includes('calçad');
                return (
                  <button
                    key={dept.id}
                    type="button"
                    onClick={() => setSelectedDeptId(dept.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 flex-shrink-0 border ${isSelected
                      ? isCalcados
                        ? 'bg-[#FFC400] text-[#050608] border-[#FFC400] shadow-sm'
                        : 'bg-[#E31B23] text-white border-[#E31B23] shadow-sm'
                      : isCalcados
                        ? 'bg-[#FFC400]/10 text-[#FFC400] hover:bg-[#FFC400]/20 border-[#FFC400]/40'
                        : 'bg-[#0D1117] text-[#9CA3AF] hover:text-[#F5F7FA] border-[#252B35] hover:border-[#3E4756]'
                      }`}
                  >
                    <span>{dept.name}</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${isSelected ? 'bg-black/25' : 'bg-[#11161D]'}`}>
                      {count}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setIsTeamModalOpen(true)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 flex-shrink-0 border border-[#FFC400]/35 bg-[#11161D] hover:bg-[#FFC400]/10 text-[#FFC400]"
                title="Gerenciar Times, definir Liderança, horários próprios e vincular colaboradores"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Times & Lideranças</span>
              </button>
            </div>
          )}

          {/* BANNER DO TIME ATIVO (EX.: CALÇADOS COM LIDERANÇA E HORÁRIO PRÓPRIO) */}
          {activeDepartment && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#FFC400]/10 border border-[#FFC400]/35 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-[#FFC400] text-[#050608]">
                  Escala Separada
                </span>
                <span className="font-heading font-bold text-[#F5F7FA] text-sm">
                  Time: {activeDepartment.name}
                </span>
                <span className="text-[#9CA3AF] flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5 text-[#00C781]" />
                  Liderança:{' '}
                  <strong className="text-[#F5F7FA]">
                    {activeDepartment.leaderName || 'Não definida'}
                  </strong>
                </span>
                {(activeDepartment.defaultEntryTime || activeDepartment.defaultExitTime) && (
                  <span className="text-[#9CA3AF] font-mono flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[#FFC400]" />
                    Horário Padrão:{' '}
                    <strong className="text-[#F5F7FA]">
                      {activeDepartment.defaultEntryTime || '--:--'} às {activeDepartment.defaultExitTime || '--:--'}
                    </strong>
                    {activeDepartment.defaultBreakTime && (
                      <span className="text-[#9CA3AF]">(Int: {activeDepartment.defaultBreakTime})</span>
                    )}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsTeamModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-[#0D1117] hover:bg-[#161D27] border border-[#FFC400]/40 text-[#FFC400] font-semibold text-xs transition flex-shrink-0 self-start sm:self-center"
              >
                Editar Liderança / Integrantes
              </button>
            </div>
          )}
        </div>
      </div>

      {/* PAINEL ENTERPRISE: DIRETRIZES CLT 5X2 */}
      <div className="bg-[#0D1117] border border-[#252B35] rounded-2xl p-4 sm:p-5 no-print shadow-sm">
        <div className="flex items-center gap-2 mb-3 text-[#F5F7FA] font-heading font-semibold text-xs uppercase tracking-wider">
          <BookOpen className="w-4 h-4 text-[#00C781]" />
          Diretrizes Trabalhistas Operacionais — Escala Exclusiva 5x2 (CLT & Portaria MTP 671):
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs text-[#9CA3AF]">
          <div className="bg-[#11161D] p-3.5 rounded-xl border border-[#252B35] hover:border-[#3E4756] transition">
            <strong className="text-[#00C781] font-heading font-semibold block mb-1">
              1. Escala 5x2 (1 Fixa + 1 Empresa)
            </strong>
            <p className="leading-relaxed">
              Cada colaborador tem 1 folga fixa semanal e a 2ª folga é escolhida pela empresa conforme a demanda da loja (editável na grade).
            </p>
          </div>
          <div className="bg-[#11141D] p-3.5 rounded-xl border border-[#252B35] hover:border-[#3E4756] transition">
            <strong className="text-[#FFC400] font-heading font-semibold block mb-1">
              2. Limite de 5 Dias Contínuos
            </strong>
            <p className="leading-relaxed">
              Auditoria em tempo real garante que nenhum colaborador ultrapasse 5 dias consecutivos de trabalho.
            </p>
          </div>
          <div className="bg-[#11141D] p-3.5 rounded-xl border border-[#252B35] hover:border-[#3E4756] transition">
            <strong className="text-[#1683FF] font-heading font-semibold block mb-1">
              3. Rotação Legal de Domingos
            </strong>
            <p className="leading-relaxed">
              Quando houver escala em domingos, o sistema limita a no máximo 2 domingos seguidos (3º domingo é FD).
            </p>
          </div>
          <div className="bg-[#11141D] p-3.5 rounded-xl border border-[#252B35] hover:border-[#3E4756] transition">
            <strong className="text-[#C084FC] font-heading font-semibold block mb-1">
              4. Abertura Diária (Exceto Natal e Ano Novo)
            </strong>
            <p className="leading-relaxed">
              Todas as lojas abrem todos os dias com cobertura garantida, fechando apenas em 25/12 (Natal) e 01/01 (Ano Novo).
            </p>
          </div>
        </div>
      </div>

      {/* GRID DA ESCALA */}
      {isLoading ? (
        <div className="py-24 flex flex-col items-center justify-center text-[#9CA3AF]">
          <RefreshCw className="w-8 h-8 animate-spin text-[#FF1F2D] mb-3" />
          <p className="text-sm font-medium">Carregando escala da loja...</p>
        </div>
      ) : (
        <ScheduleGrid
          year={selectedYear}
          month={selectedMonth}
          employees={filteredEmployees}
          shifts={shifts}
          complianceReport={complianceReport}
          storeName={activeStore?.name}
          storeCode={activeStore?.code}
          teamName={activeDepartment?.name}
          teamLeader={activeDepartment?.leaderName}
          isGenerating={isGenerating}
          groupByShiftPeriod={groupByShiftPeriod}
          onUpdateShift={handleUpdateShift}
          onRegenerateSchedule={handleGenerateSchedule}
          onEditEmployee={handleOpenEditEmployee}
          onReorderEmployees={handleReorderEmployees}
        />
      )}

      {/* MODAL EDITOR DE COLABORADORES */}
      <EmployeeManagerModal
        isOpen={isEmployeeModalOpen}
        onClose={() => {
          setIsEmployeeModalOpen(false);
          setEmployeeToEdit(null);
        }}
        year={selectedYear}
        month={selectedMonth}
        stores={stores}
        defaultStoreId={selectedStoreId}
        defaultDepartmentId={selectedDeptId || undefined}
        isSuperAdmin={isSuperAdmin}
        departments={departments}
        employees={allStoreEmployees.length > 0 ? allStoreEmployees : employees}
        existingShifts={shifts}
        employeeToEdit={employeeToEdit}
        onEmployeeAddedOrRemoved={loadScheduleData}
        onEmployeeSaved={(savedEmp, updatedShifts, nextMonth) => {
          const targetStore = savedEmp.storeId || selectedStoreId;
          const movedToOtherStore = Boolean(selectedStoreId && targetStore && targetStore !== selectedStoreId);
          if (targetStore) {
            saveLocalEmployeeOverride(targetStore, savedEmp);
          }
          if (movedToOtherStore && selectedStoreId) {
            markLocalEmployeeDeleted(selectedStoreId, savedEmp.id);
          }

          setAllStoreEmployees((prev) => {
            const exists = prev.some((e) => e.id === savedEmp.id);
            const nextList = movedToOtherStore
              ? prev.filter((e) => e.id !== savedEmp.id)
              : exists
                ? prev.map((e) => (e.id === savedEmp.id ? savedEmp : e))
                : [...prev, savedEmp];
            setStores((prevStores) =>
              prevStores.map((st) => {
                if (st.id === selectedStoreId) {
                  return { ...st, employeesCount: nextList.length };
                }
                if (movedToOtherStore && st.id === targetStore) {
                  return { ...st, employeesCount: (st.employeesCount ?? 0) + 1 };
                }
                return st;
              })
            );
            return nextList;
          });

          setEmployees((prev) => {
            const belongsToActiveFilter =
              !movedToOtherStore && (!selectedDeptId || savedEmp.departmentId === selectedDeptId);
            const exists = prev.some((e) => e.id === savedEmp.id);
            if (!belongsToActiveFilter) {
              return prev.filter((e) => e.id !== savedEmp.id);
            }
            if (exists) {
              return prev.map((e) => (e.id === savedEmp.id ? savedEmp : e));
            }
            return [...prev, savedEmp];
          });

          if (Array.isArray(updatedShifts) && updatedShifts.length > 0) {
            if (targetStore) {
              replaceLocalEmployeeShifts(targetStore, selectedYear, selectedMonth, savedEmp.id, updatedShifts);
            }
            setShifts((prev) => [
              ...prev.filter((s) => s.employeeId !== savedEmp.id),
              ...updatedShifts
            ]);
          }

          if (nextMonth && targetStore && Array.isArray(nextMonth.shifts) && nextMonth.shifts.length > 0) {
            replaceLocalEmployeeShifts(
              targetStore,
              nextMonth.year,
              nextMonth.month,
              savedEmp.id,
              nextMonth.shifts
            );
          }

          setFeedbackMessage({
            type: 'success',
            text:
              Array.isArray(updatedShifts) && updatedShifts.length > 0
                ? `Dados e escala 5x2 de "${savedEmp.name}" atualizados automaticamente!`
                : `Dados de "${savedEmp.name}" salvos com sucesso!`
          });
          setTimeout(() => setFeedbackMessage(null), 3500);
        }}
        onEmployeeDeleted={(deletedId) => {
          if (selectedStoreId) {
            markLocalEmployeeDeleted(selectedStoreId, deletedId);
          }
          setAllStoreEmployees((prev) => {
            const nextList = prev.filter((e) => e.id !== deletedId);
            setStores((prevStores) =>
              prevStores.map((st) =>
                st.id === selectedStoreId
                  ? { ...st, employeesCount: nextList.length }
                  : st
              )
            );
            return nextList;
          });
          setEmployees((prev) => prev.filter((e) => e.id !== deletedId));
          setShifts((prev) => prev.filter((s) => s.employeeId !== deletedId));
        }}
      />

      {/* MODAL GERENCIADOR DE TIMES & LIDERANÇAS (EX.: CALÇADOS) */}
      <TeamManagerModal
        isOpen={isTeamModalOpen}
        onClose={() => setIsTeamModalOpen(false)}
        storeId={selectedStoreId}
        storeName={activeStore?.name}
        departments={departments}
        allStoreEmployees={allStoreEmployees}
        initialDepartmentId={selectedDeptId || undefined}
        onUpdated={async (selectDeptId, savedDept, updatedEmps) => {
          if (selectedStoreId && savedDept) {
            saveLocalDepartmentOverride(selectedStoreId, savedDept);
            setDepartments((prev) => {
              const exists = prev.some((d) => d.id === savedDept.id);
              return exists
                ? prev.map((d) => (d.id === savedDept.id ? savedDept : d))
                : [...prev, savedDept];
            });
          }
          if (selectedStoreId && Array.isArray(updatedEmps) && updatedEmps.length > 0) {
            saveLocalEmployeesBatch(selectedStoreId, updatedEmps);
            setAllStoreEmployees(updatedEmps);
            const activeDept = selectDeptId ?? selectedDeptId;
            setEmployees(
              activeDept ? updatedEmps.filter((e) => e.departmentId === activeDept) : updatedEmps
            );
          }
          await loadDepartments(selectedStoreId);
          if (selectDeptId) {
            setSelectedDeptId(selectDeptId);
          }
          await loadScheduleData();
        }}
      />

      {/* MODAL GESTOR DE LOJAS / FILIAIS (EXCLUSIVO PROGRAMADOR) */}
      {isSuperAdmin && (
        <StoreSelectorModal
          isOpen={isStoreModalOpen}
          onClose={() => setIsStoreModalOpen(false)}
          stores={stores}
          selectedStoreId={selectedStoreId}
          currentUserEmail={currentUser.email}
          onSelectStore={(storeId) => {
            setSelectedStoreId(storeId);
            setSelectedDeptId('');
          }}
          onStoreCreated={async (createdStore, createdDepts) => {
            if (createdStore) {
              saveLocalStoreOverride(createdStore);
              setStores((prev) =>
                prev.some((s) => s.id === createdStore.id) ? prev : [...prev, createdStore]
              );
              if (Array.isArray(createdDepts) && createdDepts.length > 0) {
                saveLocalDepartmentsBatch(createdStore.id, createdDepts);
              }
            }
            await loadStores();
          }}
          onStoreUpdated={async (updatedStore) => {
            saveLocalStoreOverride(updatedStore);
            setStores((prev) =>
              prev.map((st) => (st.id === updatedStore.id ? { ...st, ...updatedStore } : st))
            );
            if (updatedStore.id === selectedStoreId) {
              setAllStoreEmployees((prev) =>
                prev.map((e) => (e.storeId === updatedStore.id ? { ...e, storeName: updatedStore.name } : e))
              );
              setEmployees((prev) =>
                prev.map((e) => (e.storeId === updatedStore.id ? { ...e, storeName: updatedStore.name } : e))
              );
            }
            await loadStores();
          }}
          onStoreDeleted={async (deletedStoreId) => {
            markLocalStoreDeleted(deletedStoreId);
            const remaining = stores.filter((s) => s.id !== deletedStoreId);
            setStores(remaining);
            if (selectedStoreId === deletedStoreId && remaining.length > 0) {
              setSelectedStoreId(remaining[0].id);
              setSelectedDeptId('');
            }
            await loadStores();
          }}
        />
      )}

      {/* MODAL COPIAR SEMANA (SEG–SEX OU SEG–DOM SEM ERROS CLT) */}
      <CopyWeekModal
        isOpen={isCopyWeekModalOpen}
        onClose={() => setIsCopyWeekModalOpen(false)}
        year={selectedYear}
        month={selectedMonth}
        storeId={selectedStoreId}
        departmentId={selectedDeptId || undefined}
        departmentName={activeDepartment?.name}
        employees={employees}
        shifts={shifts}
        onCopied={(newShifts, newReport, msg) => {
          setShifts(newShifts);
          if (selectedStoreId) {
            saveLocalBatchShifts(selectedStoreId, selectedYear, selectedMonth, newShifts);
          }
          if (newReport) setComplianceReport(newReport);
          setFeedbackMessage({ type: 'success', text: msg });
          setTimeout(() => setFeedbackMessage(null), 4000);
        }}
      />

      {/* ORGANIZADOR DE LUGARES / SETORES — MANHÃ (ABERTURA) E FECHAMENTO */}
      <FloorPlanOrganizerModal
        isOpen={isFloorPlanModalOpen}
        onClose={() => setIsFloorPlanModalOpen(false)}
        year={selectedYear}
        month={selectedMonth}
        storeId={selectedStoreId}
        storeName={activeStore?.name}
        teamName={activeDepartment?.name}
        employees={filteredEmployees}
        shifts={shifts}
        onEmployeesUpdated={(updatedEmps) => {
          if (selectedStoreId && updatedEmps.length > 0) {
            saveLocalEmployeesBatch(selectedStoreId, updatedEmps);
          }
          const byId = new Map(updatedEmps.map((e) => [e.id, e]));
          setAllStoreEmployees((prev) => prev.map((e) => byId.get(e.id) || e));
          setEmployees((prev) => prev.map((e) => byId.get(e.id) || e));
          setFeedbackMessage({
            type: 'success',
            text: `Lugares (Manhã & Fechamento) atualizados para ${updatedEmps.length} colaborador(es)!`
          });
          setTimeout(() => setFeedbackMessage(null), 3500);
        }}
        onDailyShiftsUpdated={(updatedShifts) => {
          if (selectedStoreId && updatedShifts.length > 0) {
            saveLocalBatchShifts(selectedStoreId, selectedYear, selectedMonth, updatedShifts);
          }
          setShifts((prev) => {
            const next = [...prev];
            for (const sh of updatedShifts) {
              const idx = next.findIndex(
                (s) => s.employeeId === sh.employeeId && s.date === sh.date
              );
              if (idx >= 0) next[idx] = sh;
              else next.push(sh);
            }
            return next;
          });
          setFeedbackMessage({
            type: 'success',
            text: `Organização diária dos setores atualizada para ${updatedShifts.length} colaborador(es)!`
          });
          setTimeout(() => setFeedbackMessage(null), 3500);
        }}
      />

      {/* MODAL DE PDF DIÁRIO FILTRADO POR TIME / SETOR */}
      <DailySchedulePdfModal
        isOpen={isDailyPdfModalOpen}
        onClose={() => setIsDailyPdfModalOpen(false)}
        year={selectedYear}
        month={selectedMonth}
        storeId={selectedStoreId}
        storeName={activeStore?.name}
        storeCode={activeStore?.code}
        departments={departments}
        initialDepartmentId={selectedDeptId}
        initialEmployees={allStoreEmployees.length > 0 ? allStoreEmployees : employees}
        initialShifts={shifts}
      />

      {/* MÓDULO DE FEEDBACK CORPORATIVO COM ASSINATURAS DIGITAIS, HISTÓRICO E PDF */}
      <FeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        storeId={selectedStoreId}
        storeName={activeStore?.name}
        storeCode={activeStore?.code}
        currentUser={currentUser}
        employees={allStoreEmployees.length > 0 ? allStoreEmployees : employees}
      />

      {/* MODAL GERENCIADOR DE ACESSOS (EXCLUSIVO PROGRAMADOR) */}
      {isSuperAdmin && (
        <AccessManagerModal
          isOpen={isAccessModalOpen}
          onClose={() => setIsAccessModalOpen(false)}
        />
      )}

      {/* CENTRAL DE DADOS, AUDITORIA & BACKUP COMPLETO (EXCLUSIVO PROGRAMADOR) */}
      {isSuperAdmin && (
        <AdminDataModal
          isOpen={isAdminDataModalOpen}
          onClose={() => setIsAdminDataModalOpen(false)}
          onJumpToStore={(storeId) => {
            setSelectedStoreId(storeId);
            setSelectedDeptId('');
          }}
          onDataRestored={async () => {
            await loadStores();
            await loadDepartments(selectedStoreId);
            await loadScheduleData();
          }}
        />
      )}
    </main>
  );
}
