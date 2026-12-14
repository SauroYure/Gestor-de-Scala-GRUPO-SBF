import { ShiftEntry } from './types';

const STORAGE_PREFIX = 'sbf_saved_shifts_v1:';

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
