import { EmployeeInfo, ShiftEntry } from './types';

const STORAGE_PREFIX = 'sbf_saved_shifts_v1:';
const EMP_STORAGE_PREFIX = 'sbf_saved_emps_v1:';
const DELETED_EMP_PREFIX = 'sbf_deleted_emps_v1:';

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
    notes: shift.notes ?? null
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
      notes: s.notes ?? null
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
      notes: s.notes ?? null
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

  let list = Array.from(byId.values());
  if (departmentId) {
    list = list.filter((e) => e.departmentId === departmentId);
  }
  return list;
}
