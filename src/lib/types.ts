export type ShiftStatus = 'TRABALHO' | 'FOLGA' | 'FOLGA_DOMINGO' | 'FERIAS' | 'ATESTADO' | 'AFASTAMENTO';

export function isAbsenceStatus(status?: ShiftStatus | null): boolean {
  return status === 'FERIAS' || status === 'ATESTADO' || status === 'AFASTAMENTO';
}

export function classifyShiftPeriod(emp: Pick<EmployeeInfo, 'role' | 'entryTime'>): 'abertura' | 'fechamento' {
  const roleLower = (emp.role || '').toLowerCase();
  if (roleLower.includes('fechamento')) return 'fechamento';
  if (roleLower.includes('abertura')) return 'abertura';
  const entry = (emp.entryTime || '').trim();
  const match = entry.match(/^(\d{1,2})/);
  if (match) {
    const hour = parseInt(match[1], 10);
    if (!Number.isNaN(hour)) {
      return hour < 12 ? 'abertura' : 'fechamento';
    }
  }
  return 'abertura';
}

/**
 * Classifica Abertura vs Fechamento para um DIA específico da escala,
 * respeitando a jornada individual alterada daquele dia (se houver).
 */
export function classifyShiftPeriodForDay(
  emp: Pick<EmployeeInfo, 'role' | 'entryTime'>,
  shift?: Pick<ShiftEntry, 'entryTime'> | null
): 'abertura' | 'fechamento' {
  const customEntry = (shift?.entryTime || '').trim();
  if (customEntry) {
    const match = customEntry.match(/^(\d{1,2})/);
    if (match) {
      const hour = parseInt(match[1], 10);
      if (!Number.isNaN(hour)) {
        return hour < 12 ? 'abertura' : 'fechamento';
      }
    }
  }
  return classifyShiftPeriod(emp);
}
export type ScheduleRegime = '5x2';
export type UserRole = 'SUPER_ADMIN' | 'STORE_USER';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  storeId: string | null; // null apenas para SUPER_ADMIN (Programador)
  storeCode?: string | null;
  storeName?: string | null;
  active: boolean;
}

export interface StoredUser extends AuthUser {
  passwordHash: string;
  createdAt: string;
}

export type AuditActionType =
  | 'SHIFT_UPDATE'
  | 'SCHEDULE_GENERATE'
  | 'COPY_WEEK'
  | 'EMPLOYEE_CREATE'
  | 'EMPLOYEE_UPDATE'
  | 'EMPLOYEE_DELETE'
  | 'DEPARTMENT_CREATE'
  | 'DEPARTMENT_UPDATE'
  | 'STORE_CREATE'
  | 'STORE_UPDATE'
  | 'STORE_DELETE'
  | 'USER_UPDATE'
  | 'FEEDBACK_CREATE'
  | 'FEEDBACK_UPDATE'
  | 'FEEDBACK_DELETE';

export type FeedbackSignatureStatus =
  | 'ASSINADO_AMBOS'
  | 'PENDENTE_COLABORADOR'
  | 'PENDENTE_RESPONSAVEL'
  | 'SEM_ASSINATURAS';

export interface FeedbackEntry {
  id: string;
  storeId: string;
  storeCode?: string | null;
  storeName?: string | null;
  employeeId: string;
  employeeName: string;
  employeeRole?: string | null;
  employeeMatricula?: string | null;
  departmentName?: string | null;
  feedbackDate: string; // YYYY-MM-DD
  responsibleName: string;
  description: string;
  additionalNotes?: string | null;
  employeeSignature?: string | null; // PNG data URL
  managerSignature?: string | null; // PNG data URL
  finalized: boolean; // true quando assinado por ambos (bloqueia alterações)
  finalizedAt?: string | null;
  createdByEmail: string;
  createdAt: string; // ISO timestamp
  updatedAt: string; // ISO timestamp
  updatedByEmail?: string | null;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string; // ISO
  actorEmail: string;
  actorName: string;
  actorRole: UserRole;
  storeId?: string | null;
  storeCode?: string | null;
  storeName?: string | null;
  action: AuditActionType;
  entityName: string;
  summary: string;
  details?: Record<string, any> | null;
}

export interface StoreInfo {
  id: string;
  code: string; // Ex: CENT-101
  name: string;
  brand: 'Centauro' | 'Nike' | 'Adidas' | 'Fisia' | 'Grupo SBF';
  city: string;
  departmentsCount?: number;
  employeesCount?: number;
}

export const STORE_WORK_SECTORS = [
  'Setor Masculino',
  'Setor Feminino',
  'Setor Futebol',
  'Setor Sala O',
  'Setor Provador',
  'Setor Caixa',
  'Setor OMS',
  'Setor Retirada de Pedidos',
  'Setor Rotativo (Roda Todos os Setores)'
] as const;

export interface EmployeeInfo {
  id: string;
  matricula: string;
  name: string;
  role?: string | null;
  workSector?: string | null; // Lugar / setor de atuação na loja durante o dia trabalhado
  storeId?: string;
  storeName?: string;
  departmentId: string;
  departmentName?: string;
  regime?: ScheduleRegime; // Exclusivamente '5x2'
  entryTime?: string; // Ex: '08:00'
  breakTime?: string; // Ex: '12:00 - 13:00' (ou '1h')
  exitTime?: string; // Ex: '17:48'
  consecutiveSundays?: number;
  consecutiveSundaysWorked?: number;
  currentWorkStreak?: number;
  preferredWeekdayOff?: number; // 1ª folga semanal — FOLGA FIXA (0 = Dom, 1 = Seg, ..., 6 = Sáb)
  secondPreferredWeekdayOff?: number | null; // 2ª folga semanal — A ESCOLHER PELA EMPRESA (null = dinâmica/automática, ou 0..6 se fixada pela empresa)
  displayOrder?: number | null; // Ordem personalizada de exibição na tabela da escala
}

export interface ShiftEntry {
  id?: string;
  employeeId: string;
  date: string; // YYYY-MM-DD
  status: ShiftStatus;
  notes?: string | null;
  entryTime?: string | null; // Horário de entrada individual alterado para este dia (opcional)
  breakTime?: string | null; // Intervalo individual alterado para este dia (opcional)
  exitTime?: string | null; // Horário de saída individual alterado para este dia (opcional)
  workSector?: string | null; // Lugar / setor na loja individual alterado para este dia (opcional)
}

export interface DepartmentInfo {
  id: string;
  name: string;
  storeId?: string;
  leaderName?: string | null;
  defaultEntryTime?: string | null;
  defaultBreakTime?: string | null;
  defaultExitTime?: string | null;
  employees?: EmployeeInfo[];
}

export interface CLTContinuousWorkViolation {
  employeeId: string;
  employeeName: string;
  regime?: ScheduleRegime;
  startDate: string;
  endDate: string;
  consecutiveDays: number;
  message: string;
}

export interface CLTSundayViolation {
  employeeId: string;
  employeeName: string;
  consecutiveSundaysWorked: number;
  sundaysDates: string[];
  message: string;
}

export interface CLTCompensatoryOffViolation {
  employeeId: string;
  employeeName: string;
  weekRange: string;
  sundayWorked: string;
  message: string;
}

export interface CLTFiveTwoViolation {
  employeeId: string;
  employeeName: string;
  weekRange: string;
  offDaysCount: number;
  message: string;
}

export interface StoreCoverageViolation {
  date: string;
  type: 'STORE_UNSTAFFED' | 'WORK_ON_CLOSED_HOLIDAY';
  employeeId?: string;
  employeeName?: string;
  message: string;
}

export interface CLTComplianceReport {
  isCompliant: boolean;
  totalEmployeesChecked: number;
  continuousWorkViolations: CLTContinuousWorkViolation[];
  sundayViolations: CLTSundayViolation[];
  compensatoryOffViolations: CLTCompensatoryOffViolation[];
  fiveTwoViolations?: CLTFiveTwoViolation[];
  storeCoverageViolations?: StoreCoverageViolation[];
  summary: {
    totalViolations: number;
    score: number; // 0 to 100%
  };
}

export interface ScheduleGenerationParams {
  year: number;
  month: number; // 1-12
  storeId?: string;
  departmentId?: string;
  initialEmployeeStates?: Record<string, {
    currentWorkStreak: number;
    consecutiveSundaysWorked: number;
  }>;
}

export const SHIFT_LABELS: Record<ShiftStatus, { code: string; label: string; bgClass: string; textClass: string }> = {
  TRABALHO: {
    code: 'T',
    label: 'Trabalho',
    bgClass: 'bg-[#11161D] border-[#252B35] hover:border-[#3E4756]',
    textClass: 'text-[#9CA3AF] hover:text-[#F5F7FA] font-mono font-medium'
  },
  FOLGA: {
    code: 'F',
    label: 'Folga Semanal',
    bgClass: 'bg-[#00C781]/15 border-[#00C781]/30 hover:border-[#00C781]/60',
    textClass: 'text-[#00C781] font-mono font-semibold'
  },
  FOLGA_DOMINGO: {
    code: 'FD',
    label: 'Folga de Domingo',
    bgClass: 'bg-[#FFC400]/15 border-[#FFC400]/40 hover:border-[#FFC400]/70',
    textClass: 'text-[#FFC400] font-mono font-bold'
  },
  FERIAS: {
    code: 'FE',
    label: 'Férias',
    bgClass: 'bg-[#1683FF]/15 border-[#1683FF]/30 hover:border-[#1683FF]/60',
    textClass: 'text-[#1683FF] font-mono font-semibold'
  },
  ATESTADO: {
    code: 'A',
    label: 'Atestado Médico',
    bgClass: 'bg-[#E31B23]/15 border-[#E31B23]/35 hover:border-[#E31B23]/70',
    textClass: 'text-[#FF5252] font-mono font-bold'
  },
  AFASTAMENTO: {
    code: 'AF',
    label: 'Afastamento',
    bgClass: 'bg-[#A855F7]/15 border-[#A855F7]/40 hover:border-[#A855F7]/70',
    textClass: 'text-[#C084FC] font-mono font-bold'
  }
};
