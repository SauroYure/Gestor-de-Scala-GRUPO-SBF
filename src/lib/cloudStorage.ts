import { DatabaseSchema } from './fileStorage';
import { ShiftEntry } from './types';

const FIREBASE_PROJECT_ID =
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'scala-grupo-sbf';
const FIREBASE_API_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyBXs5NgCYeomj6U-Lmd-7j9q-CTNuAFTuE';

const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/sbf_app`;

const CORE_HYDRATE_TTL_MS = 2500;
const UNAVAILABLE_BACKOFF_MS = 60000;
const FETCH_TIMEOUT_MS = 4500;

let lastCoreHydrateAt = 0;
let cloudUnavailableUntil = 0;
let lastCloudError: string | null = null;
const loadedMonthsAt = new Map<string, number>();

export function isCloudSyncEnabled(): boolean {
  if (process.env.DISABLE_CLOUD_SYNC === 'true') return false;
  return Boolean(
    process.env.VERCEL ||
      process.env.NODE_ENV === 'production' ||
      process.env.ENABLE_CLOUD_SYNC === 'true'
  );
}

export function getCloudSyncStatus(): {
  enabled: boolean;
  available: boolean;
  projectId: string;
  lastError: string | null;
} {
  return {
    enabled: isCloudSyncEnabled(),
    available: isCloudSyncEnabled() && Date.now() >= cloudUnavailableUntil,
    projectId: FIREBASE_PROJECT_ID,
    lastError: lastCloudError
  };
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      cache: 'no-store',
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
}

function docUrl(docId: string): string {
  return `${FIRESTORE_BASE_URL}/${encodeURIComponent(docId)}?key=${encodeURIComponent(FIREBASE_API_KEY)}`;
}

async function readFirestoreDoc(docId: string): Promise<{ status: number; fields?: Record<string, any> }> {
  const res = await fetchWithTimeout(docUrl(docId), { method: 'GET' });
  if (res.status === 404) {
    return { status: 404 };
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    if (res.status === 403 || res.status === 400) {
      cloudUnavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
      lastCloudError = `Firestore HTTP ${res.status}: ${txt.slice(0, 180)}`;
    }
    return { status: res.status };
  }
  const data = await res.json();
  return { status: 200, fields: data.fields || {} };
}

async function writeFirestoreDoc(docId: string, fields: Record<string, any>): Promise<boolean> {
  const res = await fetchWithTimeout(docUrl(docId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields })
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    if (res.status === 403 || res.status === 400) {
      cloudUnavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
      lastCloudError = `Firestore write HTTP ${res.status}: ${txt.slice(0, 180)}`;
    }
    return false;
  }
  cloudUnavailableUntil = 0;
  lastCloudError = null;
  return true;
}

function groupShiftsByMonth(shifts: ShiftEntry[]): Map<string, ShiftEntry[]> {
  const map = new Map<string, ShiftEntry[]>();
  for (const s of shifts) {
    const ym = (s.date || '').slice(0, 7);
    if (!ym || ym.length !== 7) continue;
    if (!map.has(ym)) map.set(ym, []);
    map.get(ym)!.push(s);
  }
  return map;
}

/**
 * Grava na nuvem (Cloud Firestore) as entidades principais (lojas, setores, colaboradores, usuários)
 * e/ou os meses de turnos alterados, mantendo persistência permanente entre instâncias Serverless da Vercel.
 */
export async function persistDatabaseToCloud(
  db: DatabaseSchema,
  options: { syncCore?: boolean; shiftMonths?: string[]; syncAllMonths?: boolean } = {}
): Promise<boolean> {
  if (!isCloudSyncEnabled()) return false;
  if (Date.now() < cloudUnavailableUntil) return false;

  const { syncCore = true, shiftMonths, syncAllMonths = false } = options;

  try {
    const byMonth = groupShiftsByMonth(db.shifts || []);
    const allMonthKeys = Array.from(byMonth.keys()).sort();

    let ok = true;

    if (syncCore) {
      const corePayload = JSON.stringify({
        stores: db.stores || [],
        departments: db.departments || [],
        employees: db.employees || [],
        users: db.users || [],
        months: allMonthKeys,
        lastUpdated: db.lastUpdated || new Date().toISOString()
      });
      const wroteCore = await writeFirestoreDoc('core', {
        payload: { stringValue: corePayload },
        lastUpdated: { stringValue: db.lastUpdated || new Date().toISOString() }
      });
      if (!wroteCore) return false;
      lastCoreHydrateAt = Date.now();
    }

    const monthsToWrite = syncAllMonths
      ? allMonthKeys
      : shiftMonths && shiftMonths.length > 0
      ? Array.from(new Set(shiftMonths))
      : [];

    for (const ym of monthsToWrite) {
      const monthShifts = byMonth.get(ym) || [];
      const wroteMonth = await writeFirestoreDoc(`shifts_${ym}`, {
        month: { stringValue: ym },
        payload: { stringValue: JSON.stringify(monthShifts) },
        lastUpdated: { stringValue: db.lastUpdated || new Date().toISOString() }
      });
      if (!wroteMonth) {
        ok = false;
      } else {
        loadedMonthsAt.set(ym, Date.now());
      }
    }

    return ok;
  } catch (err: any) {
    lastCloudError = err?.message || 'Erro de rede ao salvar no Firestore';
    return false;
  }
}

/**
 * Hidrata o cache em memória a partir do Cloud Firestore antes de leituras/escritas.
 * - Na primeira execução com Firestore vazio (404), faz seed automático com o banco inicial.
 * - Em caso de Firestore ainda desativado (403), entra em backoff e mantém fallback local/bundle sem quebrar o sistema.
 */
export async function hydrateDatabaseFromCloud(
  currentDb: DatabaseSchema,
  applyMergedDb: (next: DatabaseSchema) => void,
  options: { targetMonth?: string; force?: boolean } = {}
): Promise<boolean> {
  if (!isCloudSyncEnabled()) return false;
  if (Date.now() < cloudUnavailableUntil) return false;

  const { targetMonth, force = false } = options;
  const now = Date.now();
  const needCore = force || now - lastCoreHydrateAt > CORE_HYDRATE_TTL_MS;
  const needMonth =
    Boolean(targetMonth) &&
    (force || now - (loadedMonthsAt.get(targetMonth!) || 0) > CORE_HYDRATE_TTL_MS);

  if (!needCore && !needMonth) {
    return true;
  }

  try {
    let nextDb: DatabaseSchema = {
      ...currentDb,
      stores: [...(currentDb.stores || [])],
      departments: [...(currentDb.departments || [])],
      employees: [...(currentDb.employees || [])],
      shifts: [...(currentDb.shifts || [])],
      users: [...(currentDb.users || [])]
    };

    let updated = false;

    if (needCore) {
      const coreRes = await readFirestoreDoc('core');
      if (coreRes.status === 404) {
        // Primeira vez com Firestore ativo: enviar o banco atual (lojas, times, colaboradores, usuários e escalas)
        await persistDatabaseToCloud(currentDb, { syncCore: true, syncAllMonths: true });
        return true;
      }
      if (coreRes.status !== 200 || !coreRes.fields?.payload?.stringValue) {
        return false;
      }

      const parsedCore = JSON.parse(coreRes.fields.payload.stringValue);
      if (Array.isArray(parsedCore.stores) && parsedCore.stores.length > 0) {
        nextDb.stores = parsedCore.stores;
      }
      if (Array.isArray(parsedCore.departments)) {
        nextDb.departments = parsedCore.departments;
      }
      if (Array.isArray(parsedCore.employees)) {
        nextDb.employees = parsedCore.employees;
      }
      if (Array.isArray(parsedCore.users)) {
        nextDb.users = parsedCore.users;
      }
      if (parsedCore.lastUpdated) {
        nextDb.lastUpdated = parsedCore.lastUpdated;
      }
      lastCoreHydrateAt = Date.now();
      updated = true;
    }

    if (needMonth && targetMonth) {
      const monthRes = await readFirestoreDoc(`shifts_${targetMonth}`);
      if (monthRes.status === 200 && monthRes.fields?.payload?.stringValue) {
        const cloudMonthShifts: ShiftEntry[] = JSON.parse(monthRes.fields.payload.stringValue);
        if (Array.isArray(cloudMonthShifts)) {
          nextDb.shifts = [
            ...nextDb.shifts.filter((s) => !s.date.startsWith(targetMonth)),
            ...cloudMonthShifts
          ];
          loadedMonthsAt.set(targetMonth, Date.now());
          updated = true;
        }
      } else if (monthRes.status === 404) {
        loadedMonthsAt.set(targetMonth, Date.now());
      }
    }

    if (updated) {
      applyMergedDb(nextDb);
    }

    return true;
  } catch (err: any) {
    lastCloudError = err?.message || 'Erro ao hidratar Firestore';
    return false;
  }
}
