import { DatabaseSchema } from './fileStorage';
import { getPrismaClient, resetPrismaClient } from './prisma';
import { ShiftEntry } from './types';

const CORE_HYDRATE_TTL_MS = 0; // Sempre lê o estado mais recente do banco central em cada requisição
const UNAVAILABLE_BACKOFF_MS = 5000; // Backoff curto (5s) para recuperar rapidamente após cold-start do banco
const FETCH_TIMEOUT_MS = 10000;

let lastCoreHydrateAt = 0;
let cloudUnavailableUntil = 0;
let lastCloudError: string | null = null;
let pgTableEnsured = false;
const loadedMonthsAt = new Map<string, number>();
const knownCloudMonths = new Set<string>();

type StorageBackend = 'vercel-kv' | 'vercel-postgres' | 'none';

function getKvConfig(): { url: string; token: string } | null {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  ).trim().replace(/\/+$/, '');
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();
  if (!url || !token) return null;
  return { url, token };
}

function detectStorageBackend(): StorageBackend {
  if (process.env.DISABLE_CLOUD_SYNC === 'true') return 'none';
  if (getKvConfig()) return 'vercel-kv';
  if (getPrismaClient()) return 'vercel-postgres';
  return 'none';
}

export function isCloudSyncEnabled(): boolean {
  return detectStorageBackend() !== 'none';
}

export function getCloudSyncStatus(): {
  enabled: boolean;
  available: boolean;
  backend: StorageBackend;
  lastError: string | null;
} {
  const backend = detectStorageBackend();
  return {
    enabled: backend !== 'none',
    available: backend !== 'none' && Date.now() >= cloudUnavailableUntil,
    backend,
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

// --- CAMADA ABSTRATA KEY-VALUE (VERCEL KV / UPSTASH REDIS OU VERCEL POSTGRES / NEON) ---

async function ensurePostgresStateTable(): Promise<boolean> {
  if (pgTableEnsured) return true;
  for (let attempt = 0; attempt < 2; attempt++) {
    const prisma = getPrismaClient();
    if (!prisma) return false;
    try {
      await prisma.$executeRawUnsafe(
        `CREATE TABLE IF NOT EXISTS sbf_app_state (
          doc_key TEXT PRIMARY KEY,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`
      );
      pgTableEnsured = true;
      cloudUnavailableUntil = 0;
      lastCloudError = null;
      return true;
    } catch (err: any) {
      lastCloudError = `Postgres init error: ${err?.message || 'connection failed'}`;
      await resetPrismaClient();
      if (attempt === 1) {
        cloudUnavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
        return false;
      }
    }
  }
  return false;
}

async function readCloudKey(key: string): Promise<{ found: boolean; value?: string; ok: boolean }> {
  const backend = detectStorageBackend();

  if (backend === 'vercel-kv') {
    const kv = getKvConfig()!;
    try {
      const res = await fetchWithTimeout(`${kv.url}/get/${encodeURIComponent(`sbf_app:${key}`)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${kv.token}` }
      });
      if (!res.ok) {
        cloudUnavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
        lastCloudError = `Vercel KV read HTTP ${res.status}`;
        return { found: false, ok: false };
      }
      const data = await res.json();
      if (data.result === null || data.result === undefined) {
        return { found: false, ok: true };
      }
      const val = typeof data.result === 'string' ? data.result : JSON.stringify(data.result);
      return { found: true, value: val, ok: true };
    } catch (err: any) {
      cloudUnavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
      lastCloudError = `Vercel KV read error: ${err?.message || 'timeout'}`;
      return { found: false, ok: false };
    }
  }

  if (backend === 'vercel-postgres') {
    const ready = await ensurePostgresStateTable();
    if (!ready) return { found: false, ok: false };
    for (let attempt = 0; attempt < 2; attempt++) {
      const prisma = getPrismaClient();
      if (!prisma) return { found: false, ok: false };
      try {
        const rows = (await prisma.$queryRawUnsafe(
          `SELECT payload FROM sbf_app_state WHERE doc_key = $1 LIMIT 1`,
          key
        )) as Array<{ payload: string }>;
        cloudUnavailableUntil = 0;
        lastCloudError = null;
        if (!rows || rows.length === 0) {
          return { found: false, ok: true };
        }
        return { found: true, value: rows[0].payload, ok: true };
      } catch (err: any) {
        lastCloudError = `Postgres read error: ${err?.message || 'query failed'}`;
        pgTableEnsured = false;
        await resetPrismaClient();
        if (attempt === 1) {
          cloudUnavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
          return { found: false, ok: false };
        }
      }
    }
  }

  return { found: false, ok: false };
}

async function writeCloudKey(key: string, value: string, updatedAt: string): Promise<boolean> {
  const backend = detectStorageBackend();

  if (backend === 'vercel-kv') {
    const kv = getKvConfig()!;
    try {
      const res = await fetchWithTimeout(kv.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${kv.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(['SET', `sbf_app:${key}`, value])
      });
      if (!res.ok) {
        cloudUnavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
        lastCloudError = `Vercel KV write HTTP ${res.status}`;
        return false;
      }
      cloudUnavailableUntil = 0;
      lastCloudError = null;
      return true;
    } catch (err: any) {
      cloudUnavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
      lastCloudError = `Vercel KV write error: ${err?.message || 'timeout'}`;
      return false;
    }
  }

  if (backend === 'vercel-postgres') {
    const ready = await ensurePostgresStateTable();
    if (!ready) return false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const prisma = getPrismaClient();
      if (!prisma) return false;
      try {
        await prisma.$executeRawUnsafe(
          `INSERT INTO sbf_app_state (doc_key, payload, updated_at)
           VALUES ($1, $2, $3)
           ON CONFLICT (doc_key) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at`,
          key,
          value,
          updatedAt
        );
        cloudUnavailableUntil = 0;
        lastCloudError = null;
        return true;
      } catch (err: any) {
        lastCloudError = `Postgres write error: ${err?.message || 'upsert failed'}`;
        pgTableEnsured = false;
        await resetPrismaClient();
        if (attempt === 1) {
          cloudUnavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
          return false;
        }
      }
    }
  }

  return false;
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
 * Persiste permanentemente na Vercel Storage (Vercel KV/Upstash Redis ou Vercel Postgres/Neon)
 * as lojas, setores, colaboradores, acessos e turnos alterados.
 */
export async function persistDatabaseToCloud(
  db: DatabaseSchema,
  options: {
    syncCore?: boolean;
    shiftMonths?: string[];
    syncAllMonths?: boolean;
    syncAudit?: boolean;
    syncFeedbacks?: boolean;
  } = {}
): Promise<boolean> {
  if (!isCloudSyncEnabled()) return false;
  if (Date.now() < cloudUnavailableUntil) return false;

  const {
    syncCore = true,
    shiftMonths,
    syncAllMonths = false,
    syncAudit = false,
    syncFeedbacks = false
  } = options;
  const updatedAt = db.lastUpdated || new Date().toISOString();

  try {
    const byMonth = groupShiftsByMonth(db.shifts || []);
    for (const mk of byMonth.keys()) knownCloudMonths.add(mk);
    if (Array.isArray(shiftMonths)) {
      for (const mk of shiftMonths) {
        if (mk) knownCloudMonths.add(mk);
      }
    }
    const allMonthKeys = Array.from(knownCloudMonths).sort();

    let ok = true;

    if (syncCore) {
      const corePayload = JSON.stringify({
        stores: db.stores || [],
        departments: db.departments || [],
        employees: db.employees || [],
        users: db.users || [],
        months: allMonthKeys,
        lastUpdated: updatedAt
      });
      const wroteCore = await writeCloudKey('core', corePayload, updatedAt);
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
      const wroteMonth = await writeCloudKey(`shifts_${ym}`, JSON.stringify(monthShifts), updatedAt);
      if (!wroteMonth) {
        ok = false;
      } else {
        loadedMonthsAt.set(ym, Date.now());
      }
    }

    if (syncAudit || syncCore || monthsToWrite.length > 0) {
      const logs = Array.isArray(db.auditLogs) ? db.auditLogs : [];
      if (logs.length > 0 || syncAudit) {
        await writeCloudKey('audit_logs', JSON.stringify(logs), updatedAt);
      }
    }

    if (syncFeedbacks) {
      const feedbacks = Array.isArray(db.feedbacks) ? db.feedbacks : [];
      const wroteFb = await writeCloudKey('feedbacks', JSON.stringify(feedbacks), updatedAt);
      if (!wroteFb) ok = false;
    }

    return ok;
  } catch (err: any) {
    lastCloudError = err?.message || 'Erro ao persistir na Vercel Storage';
    return false;
  }
}

/**
 * Hidrata o cache em memória a partir da Vercel Storage antes de leituras/escritas.
 * - Se o banco na Vercel estiver conectado e vazio, faz seed automático com todas as lojas e escalas iniciais.
 * - Se ainda não houver banco conectado na aba Storage da Vercel, opera normalmente com JSON local/bundle sem travar.
 */
export async function hydrateDatabaseFromCloud(
  currentDb: DatabaseSchema,
  applyMergedDb: (next: DatabaseSchema) => void,
  options: {
    targetMonth?: string;
    targetMonths?: string[];
    force?: boolean;
    skipCore?: boolean;
    loadAllMonths?: boolean;
    loadAudit?: boolean;
    loadFeedbacks?: boolean;
  } = {}
): Promise<boolean> {
  if (!isCloudSyncEnabled()) return false;
  if (Date.now() < cloudUnavailableUntil) return false;

  const {
    targetMonth,
    targetMonths,
    force = false,
    skipCore = false,
    loadAllMonths = false,
    loadAudit = false,
    loadFeedbacks = false
  } = options;
  const now = Date.now();
  const requestedMonths = new Set<string>();
  if (targetMonth) requestedMonths.add(targetMonth);
  if (Array.isArray(targetMonths)) {
    for (const m of targetMonths) {
      if (m) requestedMonths.add(m);
    }
  }
  const needCore =
    !skipCore && (force || loadAllMonths || now - lastCoreHydrateAt >= CORE_HYDRATE_TTL_MS);
  const monthsNeedingFetch = Array.from(requestedMonths).filter(
    (ym) => force || now - (loadedMonthsAt.get(ym) || 0) >= CORE_HYDRATE_TTL_MS
  );

  if (
    !needCore &&
    monthsNeedingFetch.length === 0 &&
    !loadAllMonths &&
    !loadAudit &&
    !loadFeedbacks
  ) {
    return true;
  }

  try {
    const nextDb: DatabaseSchema = {
      ...currentDb,
      stores: [...(currentDb.stores || [])],
      departments: [...(currentDb.departments || [])],
      employees: [...(currentDb.employees || [])],
      shifts: [...(currentDb.shifts || [])],
      users: [...(currentDb.users || [])],
      auditLogs: [...(currentDb.auditLogs || [])],
      feedbacks: [...(currentDb.feedbacks || [])]
    };

    let updated = false;
    let cloudMonthsList: string[] = [];

    if (needCore) {
      const coreRes = await readCloudKey('core');
      if (!coreRes.ok) return false;
      if (!coreRes.found) {
        await persistDatabaseToCloud(currentDb, { syncCore: true, syncAllMonths: true, syncAudit: true });
        return true;
      }

      const parsedCore = JSON.parse(coreRes.value!);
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
      if (Array.isArray(parsedCore.months)) {
        cloudMonthsList = parsedCore.months;
        for (const mk of cloudMonthsList) {
          if (mk) knownCloudMonths.add(mk);
        }
      }
      if (parsedCore.lastUpdated) {
        nextDb.lastUpdated = parsedCore.lastUpdated;
      }
      lastCoreHydrateAt = Date.now();
      updated = true;
    }

    const monthsToLoad = new Set<string>(monthsNeedingFetch);
    if (loadAllMonths) {
      for (const mk of cloudMonthsList) {
        if (mk) monthsToLoad.add(mk);
      }
    }

    for (const ym of monthsToLoad) {
      const monthRes = await readCloudKey(`shifts_${ym}`);
      if (monthRes.ok && monthRes.found && monthRes.value) {
        const cloudMonthShifts: ShiftEntry[] = JSON.parse(monthRes.value);
        if (Array.isArray(cloudMonthShifts)) {
          nextDb.shifts = [
            ...nextDb.shifts.filter((s) => !s.date.startsWith(ym)),
            ...cloudMonthShifts
          ];
          loadedMonthsAt.set(ym, Date.now());
          updated = true;
        }
      } else if (monthRes.ok && !monthRes.found) {
        loadedMonthsAt.set(ym, Date.now());
      }
    }

    if (loadAudit) {
      const auditRes = await readCloudKey('audit_logs');
      if (auditRes.ok && auditRes.found && auditRes.value) {
        const parsedLogs = JSON.parse(auditRes.value);
        if (Array.isArray(parsedLogs)) {
          nextDb.auditLogs = parsedLogs;
          updated = true;
        }
      }
    }

    if (loadFeedbacks) {
      const fbRes = await readCloudKey('feedbacks');
      if (fbRes.ok && fbRes.found && fbRes.value) {
        const parsedFbs = JSON.parse(fbRes.value);
        if (Array.isArray(parsedFbs)) {
          nextDb.feedbacks = parsedFbs;
          updated = true;
        }
      }
    }

    if (updated) {
      applyMergedDb(nextDb);
    }

    return true;
  } catch (err: any) {
    lastCloudError = err?.message || 'Erro ao carregar dados da Vercel Storage';
    return false;
  }
}
