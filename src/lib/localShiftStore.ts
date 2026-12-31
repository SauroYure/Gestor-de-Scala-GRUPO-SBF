import { AuditLogEntry, DepartmentInfo, EmployeeInfo, FeedbackEntry, ShiftEntry, StoreInfo } from './types';

const STORAGE_PREFIX = 'sbf_saved_shifts_v1:';
const EMP_STORAGE_PREFIX = 'sbf_saved_emps_v1:';
const DELETED_EMP_PREFIX = 'sbf_deleted_emps_v1:';
const DEPT_STORAGE_PREFIX = 'sbf_saved_depts_v1:';
const STORE_STORAGE_KEY = 'sbf_saved_stores_v1';
const DELETED_STORE_KEY = 'sbf_deleted_stores_v1';
const VIEW_STATE_PREFIX = 'sbf_view_state_v1:';
const AUDIT_LOG_KEY = 'sbf_audit_logs_v1';
const EMP_ORDER_PREFIX = 'sbf_emp_order_v1:';
const FEEDBACK_STORAGE_PREFIX = 'sbf_feedbacks_v1:';
const DELETED_FEEDBACK_PREFIX = 'sbf_deleted_feedbacks_v1:';

function buildKey(storeId: string, year: number, month: number): string {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  return `${STORAGE_PREFIX}${storeId}:${ym}`;
}

function readOverrideMap(storeId: string, year: number, month: number): Record<string, ShiftEntry> {
  if (typeof window === 'undefined' || !storeId) return {};
  try {
    const raw = window.localStorage.getItem(buildKey(storeId, year, month));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeOverrideMap(
  storeId: string,
  year: number,
  month: number,
  map: Record<string, ShiftEntry>
): void {
  if (typeof window === 'undefined' || !storeId) return;
  try {
    window.localStorage.setItem(buildKey(storeId, year, month), JSON.stringify(map));
  } catch {
    // ignora quota cheia ou modo privado
  }
}

/**
 * Salva uma alteração individual de folga/turno no armazenamento durável do navegador.
 */
export function saveLocalShiftOverride(
  storeId: string,
  year: number,
  month: number,
  shift: ShiftEntry
): void {
  if (!storeId || !shift?.employeeId || !shift?.date) return;
  const map = readOverrideMap(storeId, year, month);
  map[`${shift.employeeId}_${shift.date}`] = {
    employeeId: shift.employeeId,
    date: shift.date,
    status: shift.status,
    notes: shift.notes ?? null,
    entryTime: shift.entryTime ?? null,
    breakTime: shift.breakTime ?? null,
    exitTime: shift.exitTime ?? null,
    workSector: shift.workSector ?? null
  };
  writeOverrideMap(storeId, year, month, map);
}

/**
 * Salva um lote de turnos (ex.: Gerar Escala 5x2 ou Copiar Semana) no armazenamento durável.
 */
export function saveLocalBatchShifts(
  storeId: string,
  year: number,
  month: number,
  shifts: ShiftEntry[]
): void {
  if (!storeId || !Array.isArray(shifts) || shifts.length === 0) return;
  const map = readOverrideMap(storeId, year, month);
  for (const s of shifts) {
    if (!s?.employeeId || !s?.date) continue;
    map[`${s.employeeId}_${s.date}`] = {
      employeeId: s.employeeId,
      date: s.date,
      status: s.status,
      notes: s.notes ?? null,
      entryTime: s.entryTime ?? null,
      breakTime: s.breakTime ?? null,
      exitTime: s.exitTime ?? null,
      workSector: s.workSector ?? null
    };
  }
  writeOverrideMap(storeId, year, month, map);
}

/**
 * Mescla os turnos vindos do servidor com as alterações salvas localmente, garantindo que
 * nenhuma edição de folga desapareça ao recarregar a página, trocar de setor ou mudar de mês.
 */
export function mergeShiftsWithLocalOverrides(
  storeId: string,
  year: number,
  month: number,
  serverShifts: ShiftEntry[],
  allowedEmployeeIds?: Set<string>
): ShiftEntry[] {
  const overrides = readOverrideMap(storeId, year, month);
  const overrideEntries = Object.values(overrides);
  if (overrideEntries.length === 0) {
    return serverShifts;
  }

  const byKey = new Map<string, ShiftEntry>();
  for (const s of serverShifts) {
    byKey.set(`${s.employeeId}_${s.date}`, s);
  }
  for (const ov of overrideEntries) {
    if (allowedEmployeeIds && !allowedEmployeeIds.has(ov.employeeId)) continue;
    byKey.set(`${ov.employeeId}_${ov.date}`, ov);
  }

  return Array.from(byKey.values());
}

/**
 * Substitui todos os turnos salvos localmente de UM colaborador específico no mês
 * (usado quando o usuário edita as folgas/escala do colaborador no modal).
 */
export function replaceLocalEmployeeShifts(
  storeId: string,
  year: number,
  month: number,
  employeeId: string,
  newShifts: ShiftEntry[]
): void {
  if (!storeId || !employeeId) return;
  const map = readOverrideMap(storeId, year, month);
  for (const key of Object.keys(map)) {
    if (key.startsWith(`${employeeId}_`)) {
      delete map[key];
    }
  }
  for (const s of newShifts) {
    if (!s?.employeeId || !s?.date) continue;
    map[`${s.employeeId}_${s.date}`] = {
      employeeId: s.employeeId,
      date: s.date,
      status: s.status,
      notes: s.notes ?? null,
      entryTime: s.entryTime ?? null,
      breakTime: s.breakTime ?? null,
      exitTime: s.exitTime ?? null,
      workSector: s.workSector ?? null
    };
  }
  writeOverrideMap(storeId, year, month, map);
}

// --- PERSISTÊNCIA LOCAL DE COLABORADORES (NOME, CARGO, HORÁRIOS E FOLGAS) ---

function readEmployeeOverrideMap(storeId: string): Record<string, EmployeeInfo> {
  if (typeof window === 'undefined' || !storeId) return {};
  try {
    const raw = window.localStorage.getItem(`${EMP_STORAGE_PREFIX}${storeId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeEmployeeOverrideMap(storeId: string, map: Record<string, EmployeeInfo>): void {
  if (typeof window === 'undefined' || !storeId) return;
  try {
    window.localStorage.setItem(`${EMP_STORAGE_PREFIX}${storeId}`, JSON.stringify(map));
  } catch {
    // ignora quota
  }
}

function readDeletedEmpIds(storeId: string): string[] {
  if (typeof window === 'undefined' || !storeId) return [];
  try {
    const raw = window.localStorage.getItem(`${DELETED_EMP_PREFIX}${storeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalEmployeeOverride(storeId: string, employee: EmployeeInfo): void {
  if (!storeId || !employee?.id) return;
  const map = readEmployeeOverrideMap(storeId);
  map[employee.id] = employee;
  writeEmployeeOverrideMap(storeId, map);

  // Se havia sido marcado como excluído antes, remover da lista de excluídos
  const deleted = readDeletedEmpIds(storeId).filter((id) => id !== employee.id);
  try {
    window.localStorage.setItem(`${DELETED_EMP_PREFIX}${storeId}`, JSON.stringify(deleted));
  } catch {
    // ignora
  }
}

export function markLocalEmployeeDeleted(storeId: string, employeeId: string): void {
  if (!storeId || !employeeId) return;
  const map = readEmployeeOverrideMap(storeId);
  delete map[employeeId];
  writeEmployeeOverrideMap(storeId, map);

  const deleted = Array.from(new Set([...readDeletedEmpIds(storeId), employeeId]));
  try {
    window.localStorage.setItem(`${DELETED_EMP_PREFIX}${storeId}`, JSON.stringify(deleted));
  } catch {
    // ignora
  }
}

export function saveLocalEmployeeOrder(storeId: string, orderedIds: string[]): void {
  if (typeof window === 'undefined' || !storeId || !Array.isArray(orderedIds)) return;
  try {
    window.localStorage.setItem(`${EMP_ORDER_PREFIX}${storeId}`, JSON.stringify(orderedIds));
  } catch {
    // ignora quota
  }
}

export function loadLocalEmployeeOrder(storeId: string): string[] {
  if (typeof window === 'undefined' || !storeId) return [];
  try {
    const raw = window.localStorage.getItem(`${EMP_ORDER_PREFIX}${storeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function applySavedEmployeeOrder(
  storeId: string,
  list: EmployeeInfo[]
): EmployeeInfo[] {
  const savedOrder = loadLocalEmployeeOrder(storeId);
  if (savedOrder.length > 0) {
    const orderIdx = new Map<string, number>();
    savedOrder.forEach((id, i) => orderIdx.set(id, i));
    return [...list].sort((a, b) => {
      const ia = orderIdx.has(a.id) ? orderIdx.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const ib = orderIdx.has(b.id) ? orderIdx.get(b.id)! : Number.MAX_SAFE_INTEGER;
      if (ia !== ib) return ia - ib;
      const da = typeof a.displayOrder === 'number' ? a.displayOrder : Number.MAX_SAFE_INTEGER;
      const db = typeof b.displayOrder === 'number' ? b.displayOrder : Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  }
  const hasDisplayOrder = list.some((e) => typeof e.displayOrder === 'number');
  if (hasDisplayOrder) {
    return [...list].sort((a, b) => {
      const da = typeof a.displayOrder === 'number' ? a.displayOrder : Number.MAX_SAFE_INTEGER;
      const db = typeof b.displayOrder === 'number' ? b.displayOrder : Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  }
  return list;
}

export function mergeEmployeesWithLocalOverrides(
  storeId: string,
  serverEmployees: EmployeeInfo[],
  departmentId?: string
): EmployeeInfo[] {
  if (!storeId) return serverEmployees;
  const overrides = readEmployeeOverrideMap(storeId);
  const deletedSet = new Set(readDeletedEmpIds(storeId));

  const byId = new Map<string, EmployeeInfo>();
  for (const emp of serverEmployees) {
    if (deletedSet.has(emp.id)) continue;
    byId.set(emp.id, emp);
  }
  for (const ov of Object.values(overrides)) {
    if (deletedSet.has(ov.id)) continue;
    if (ov.storeId && ov.storeId !== storeId) continue;
    byId.set(ov.id, ov);
  }

  let list = applySavedEmployeeOrder(storeId, Array.from(byId.values()));
  if (departmentId) {
    list = list.filter((e) => e.departmentId === departmentId);
  }
  return list;
}

export function saveLocalEmployeesBatch(storeId: string, employees: EmployeeInfo[]): void {
  if (!storeId || !Array.isArray(employees) || employees.length === 0) return;
  const map = readEmployeeOverrideMap(storeId);
  const deletedSet = new Set(readDeletedEmpIds(storeId));
  for (const emp of employees) {
    if (!emp?.id) continue;
    map[emp.id] = emp;
    deletedSet.delete(emp.id);
  }
  writeEmployeeOverrideMap(storeId, map);
  try {
    window.localStorage.setItem(`${DELETED_EMP_PREFIX}${storeId}`, JSON.stringify(Array.from(deletedSet)));
  } catch {
    // ignora
  }
}

// --- PERSISTÊNCIA LOCAL DE TIMES / DEPARTAMENTOS ---

function readDepartmentOverrideMap(storeId: string): Record<string, DepartmentInfo> {
  if (typeof window === 'undefined' || !storeId) return {};
  try {
    const raw = window.localStorage.getItem(`${DEPT_STORAGE_PREFIX}${storeId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeDepartmentOverrideMap(storeId: string, map: Record<string, DepartmentInfo>): void {
  if (typeof window === 'undefined' || !storeId) return;
  try {
    window.localStorage.setItem(`${DEPT_STORAGE_PREFIX}${storeId}`, JSON.stringify(map));
  } catch {
    // ignora quota
  }
}

export function saveLocalDepartmentOverride(storeId: string, dept: DepartmentInfo): void {
  if (!storeId || !dept?.id) return;
  const map = readDepartmentOverrideMap(storeId);
  map[dept.id] = { ...dept, storeId };
  writeDepartmentOverrideMap(storeId, map);
}

export function saveLocalDepartmentsBatch(storeId: string, depts: DepartmentInfo[]): void {
  if (!storeId || !Array.isArray(depts) || depts.length === 0) return;
  const map = readDepartmentOverrideMap(storeId);
  for (const d of depts) {
    if (!d?.id) continue;
    map[d.id] = { ...d, storeId };
  }
  writeDepartmentOverrideMap(storeId, map);
}

export function mergeDepartmentsWithLocalOverrides(
  storeId: string,
  serverDepts: DepartmentInfo[]
): DepartmentInfo[] {
  if (!storeId) return serverDepts;
  const overrides = readDepartmentOverrideMap(storeId);
  const overrideValues = Object.values(overrides);
  if (overrideValues.length === 0) return serverDepts;

  const byId = new Map<string, DepartmentInfo>();
  for (const d of serverDepts) {
    byId.set(d.id, d);
  }
  for (const ov of overrideValues) {
    if (ov.storeId && ov.storeId !== storeId) continue;
    byId.set(ov.id, ov);
  }
  return Array.from(byId.values());
}

// --- PERSISTÊNCIA LOCAL DE LOJAS / FILIAIS ---

function readStoreOverrideMap(): Record<string, StoreInfo> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function readDeletedStoreIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELETED_STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function saveLocalStoreOverride(store: StoreInfo): void {
  if (typeof window === 'undefined' || !store?.id) return;
  const map = readStoreOverrideMap();
  map[store.id] = store;
  try {
    window.localStorage.setItem(STORE_STORAGE_KEY, JSON.stringify(map));
    const deleted = readDeletedStoreIds().filter((id) => id !== store.id);
    window.localStorage.setItem(DELETED_STORE_KEY, JSON.stringify(deleted));
  } catch {
    // ignora quota
  }
}

export function markLocalStoreDeleted(storeId: string): void {
  if (typeof window === 'undefined' || !storeId) return;
  const map = readStoreOverrideMap();
  delete map[storeId];
  try {
    window.localStorage.setItem(STORE_STORAGE_KEY, JSON.stringify(map));
    const deleted = Array.from(new Set([...readDeletedStoreIds(), storeId]));
    window.localStorage.setItem(DELETED_STORE_KEY, JSON.stringify(deleted));
  } catch {
    // ignora
  }
}

export function computeStoreEmployeeCountWithLocalOverrides(
  storeId: string,
  serverEmployeeIds: string[] = []
): number {
  if (!storeId) return serverEmployeeIds.length;
  const overrides = readEmployeeOverrideMap(storeId);
  const deletedSet = new Set(readDeletedEmpIds(storeId));

  const activeIds = new Set<string>();
  for (const id of serverEmployeeIds) {
    if (!deletedSet.has(id)) {
      const ov = overrides[id];
      if (ov && ov.storeId && ov.storeId !== storeId) continue;
      activeIds.add(id);
    }
  }
  for (const ov of Object.values(overrides)) {
    if (!ov?.id || deletedSet.has(ov.id)) continue;
    if (ov.storeId && ov.storeId !== storeId) continue;
    activeIds.add(ov.id);
  }
  return activeIds.size;
}

export function mergeStoresWithLocalOverrides(
  serverStores: StoreInfo[],
  serverEmployeeIdsByStore?: Record<string, string[]>
): StoreInfo[] {
  const overrides = readStoreOverrideMap();
  const deletedSet = new Set(readDeletedStoreIds());
  const byId = new Map<string, StoreInfo>();
  for (const s of serverStores) {
    if (deletedSet.has(s.id)) continue;
    byId.set(s.id, { ...s });
  }
  for (const ov of Object.values(overrides)) {
    if (deletedSet.has(ov.id)) continue;
    const existing = byId.get(ov.id);
    byId.set(ov.id, existing ? { ...existing, ...ov } : { ...ov });
  }

  return Array.from(byId.values()).map((store) => {
    const serverIds = serverEmployeeIdsByStore?.[store.id];
    if (serverIds !== undefined) {
      return {
        ...store,
        employeesCount: computeStoreEmployeeCountWithLocalOverrides(store.id, serverIds)
      };
    }
    if (!serverStores.some((s) => s.id === store.id)) {
      return {
        ...store,
        employeesCount: computeStoreEmployeeCountWithLocalOverrides(store.id, [])
      };
    }
    return store;
  });
}

// --- PERSISTÊNCIA DO CONTEXTO DE VISUALIZAÇÃO (LOJA, TIME, MÊS E ANO) ---

export interface SavedViewState {
  storeId?: string;
  departmentId?: string;
  year?: number;
  month?: number;
}

export function saveLocalViewState(userKey: string, state: SavedViewState): void {
  if (typeof window === 'undefined' || !userKey) return;
  try {
    window.localStorage.setItem(
      `${VIEW_STATE_PREFIX}${userKey.toLowerCase()}`,
      JSON.stringify(state)
    );
  } catch {
    // ignora
  }
}

export function loadLocalViewState(userKey: string): SavedViewState | null {
  if (typeof window === 'undefined' || !userKey) return null;
  try {
    const raw = window.localStorage.getItem(`${VIEW_STATE_PREFIX}${userKey.toLowerCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// --- HISTÓRICO DE AUDITORIA LOCAL + CONSOLIDAÇÃO GERAL PARA O PROGRAMADOR ---

export function getLocalAuditLogs(): AuditLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AUDIT_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendLocalAuditLog(entry: AuditLogEntry): void {
  if (typeof window === 'undefined' || !entry?.id) return;
  try {
    const current = getLocalAuditLogs().filter((item) => item.id !== entry.id);
    const next = [entry, ...current].slice(0, 1000);
    window.localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(next));
  } catch {
    // ignora quota
  }
}

export function mergeAuditLogsWithLocal(serverLogs: AuditLogEntry[]): AuditLogEntry[] {
  const localLogs = getLocalAuditLogs();
  const byId = new Map<string, AuditLogEntry>();
  for (const log of serverLogs) {
    byId.set(log.id, log);
  }
  for (const log of localLogs) {
    byId.set(log.id, log);
  }
  return Array.from(byId.values()).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

/**
 * Consolida TODOS os dados salvos localmente em todas as lojas e meses para o Painel do Programador
 * e para o Backup Completo (JSON/CSV).
 */
export function collectAllLocalOverrides(): {
  stores: StoreInfo[];
  departments: DepartmentInfo[];
  employees: EmployeeInfo[];
  deletedEmployeeIds: Set<string>;
  shifts: ShiftEntry[];
  auditLogs: AuditLogEntry[];
} {
  if (typeof window === 'undefined') {
    return {
      stores: [],
      departments: [],
      employees: [],
      deletedEmployeeIds: new Set<string>(),
      shifts: [],
      auditLogs: []
    };
  }

  const stores = Object.values(readStoreOverrideMap());
  const departments: DepartmentInfo[] = [];
  const employees: EmployeeInfo[] = [];
  const deletedEmployeeIds = new Set<string>();
  const shifts: ShiftEntry[] = [];

  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;

      if (key.startsWith(DEPT_STORAGE_PREFIX)) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          departments.push(...(Object.values(parsed) as DepartmentInfo[]));
        }
      } else if (key.startsWith(EMP_STORAGE_PREFIX)) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          employees.push(...(Object.values(parsed) as EmployeeInfo[]));
        }
      } else if (key.startsWith(DELETED_EMP_PREFIX)) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const id of parsed) deletedEmployeeIds.add(String(id));
        }
      } else if (key.startsWith(STORAGE_PREFIX)) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          shifts.push(...(Object.values(parsed) as ShiftEntry[]));
        }
      }
    }
  } catch {
    // ignora item corrompido
  }

  return {
    stores,
    departments,
    employees,
    deletedEmployeeIds,
    shifts,
    auditLogs: getLocalAuditLogs()
  };
}

// --- PERSISTÊNCIA LOCAL DURÁVEL DE FEEDBACKS & ASSINATURAS DIGITAIS ---

function readFeedbackOverrideMap(storeId: string): Record<string, FeedbackEntry> {
  if (typeof window === 'undefined' || !storeId) return {};
  try {
    const raw = window.localStorage.getItem(`${FEEDBACK_STORAGE_PREFIX}${storeId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function readDeletedFeedbackIds(storeId: string): string[] {
  if (typeof window === 'undefined' || !storeId) return [];
  try {
    const raw = window.localStorage.getItem(`${DELETED_FEEDBACK_PREFIX}${storeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function saveLocalFeedbackOverride(storeId: string, feedback: FeedbackEntry): void {
  if (typeof window === 'undefined' || !storeId || !feedback?.id) return;
  const map = readFeedbackOverrideMap(storeId);
  map[feedback.id] = feedback;
  try {
    window.localStorage.setItem(`${FEEDBACK_STORAGE_PREFIX}${storeId}`, JSON.stringify(map));
    const deleted = readDeletedFeedbackIds(storeId).filter((id) => id !== feedback.id);
    window.localStorage.setItem(`${DELETED_FEEDBACK_PREFIX}${storeId}`, JSON.stringify(deleted));
  } catch {
    // ignora quota cheia
  }
}

export function markLocalFeedbackDeleted(storeId: string, feedbackId: string): void {
  if (typeof window === 'undefined' || !storeId || !feedbackId) return;
  const map = readFeedbackOverrideMap(storeId);
  delete map[feedbackId];
  try {
    window.localStorage.setItem(`${FEEDBACK_STORAGE_PREFIX}${storeId}`, JSON.stringify(map));
    const deleted = Array.from(new Set([...readDeletedFeedbackIds(storeId), feedbackId]));
    window.localStorage.setItem(`${DELETED_FEEDBACK_PREFIX}${storeId}`, JSON.stringify(deleted));
  } catch {
    // ignora
  }
}

export function mergeFeedbacksWithLocalOverrides(
  storeId: string,
  serverFeedbacks: FeedbackEntry[]
): FeedbackEntry[] {
  const deletedSet = storeId ? new Set(readDeletedFeedbackIds(storeId)) : new Set<string>();
  const byId = new Map<string, FeedbackEntry>();
  for (const fb of serverFeedbacks) {
    if (deletedSet.has(fb.id)) continue;
    byId.set(fb.id, fb);
  }
  if (storeId) {
    const localMap = readFeedbackOverrideMap(storeId);
    for (const fb of Object.values(localMap)) {
      if (deletedSet.has(fb.id)) continue;
      const existing = byId.get(fb.id);
      if (!existing || (fb.updatedAt || '') >= (existing.updatedAt || '')) {
        byId.set(fb.id, fb);
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    (b.feedbackDate || '').localeCompare(a.feedbackDate || '') ||
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );
}
