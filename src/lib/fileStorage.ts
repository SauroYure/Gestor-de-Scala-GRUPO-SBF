import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { StoreInfo, DepartmentInfo, EmployeeInfo, ShiftEntry, StoredUser, AuditLogEntry, FeedbackEntry } from './types';
import bundledDatabaseJson from '../../data/app_database.json';
import { hydrateDatabaseFromCloud, persistDatabaseToCloud, getCloudSyncStatus, isCloudSyncEnabled } from './cloudStorage';

export interface DatabaseSchema {
  stores: StoreInfo[];
  departments: DepartmentInfo[];
  employees: EmployeeInfo[];
  shifts: ShiftEntry[];
  users?: StoredUser[];
  auditLogs?: AuditLogEntry[];
  feedbacks?: FeedbackEntry[];
  lastUpdated: string;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE_PATH = path.join(DATA_DIR, 'app_database.json');
const TMP_DATA_DIR = path.join(os.tmpdir(), 'escala-sbf-data');
const TMP_DB_FILE_PATH = path.join(TMP_DATA_DIR, 'app_database.json');
const AUTH_SECRET_FILE_PATH = path.join(DATA_DIR, '.auth_secret');
const TMP_AUTH_SECRET_FILE_PATH = path.join(TMP_DATA_DIR, '.auth_secret');

function cloneBundledDatabase(): DatabaseSchema {
  const raw = JSON.parse(JSON.stringify(bundledDatabaseJson)) as Partial<DatabaseSchema>;
  return {
    stores: Array.isArray(raw.stores) && raw.stores.length > 0 ? raw.stores : INITIAL_STORES,
    departments:
      Array.isArray(raw.departments) && raw.departments.length > 0
        ? raw.departments
        : INITIAL_DEPARTMENTS,
    employees:
      Array.isArray(raw.employees) && raw.employees.length > 0 ? raw.employees : INITIAL_EMPLOYEES,
    shifts: Array.isArray(raw.shifts) ? raw.shifts : [],
    users: Array.isArray(raw.users) ? raw.users : [],
    auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
    feedbacks: Array.isArray(raw.feedbacks) ? raw.feedbacks : [],
    lastUpdated: raw.lastUpdated || new Date().toISOString()
  };
}

// Dados Padrão Iniciais do Grupo SBF (Lojas, Setores e Colaboradores)
const INITIAL_STORES: StoreInfo[] = [
  {
    id: 'store-1',
    code: 'CENT-101',
    name: 'Centauro - Shopping Anália Franco',
    brand: 'Centauro',
    city: 'São Paulo - SP'
  },
  {
    id: 'store-2',
    code: 'NIKE-204',
    name: 'Nike Store - Shopping Morumbi',
    brand: 'Nike',
    city: 'São Paulo - SP'
  },
  {
    id: 'store-3',
    code: 'CENT-305',
    name: 'Centauro - Barra Shopping',
    brand: 'Centauro',
    city: 'Rio de Janeiro - RJ'
  }
];

const INITIAL_DEPARTMENTS: DepartmentInfo[] = [
  // Loja 1 (Centauro Anália Franco)
  { id: 'dept-1', name: 'Vendas & Atendimento', storeId: 'store-1' },
  { id: 'dept-1-calcados', name: 'Calçados', storeId: 'store-1', leaderName: 'Líder de Calçados', defaultEntryTime: '10:00', defaultBreakTime: '14:00 - 15:00', defaultExitTime: '19:48' },
  { id: 'dept-2', name: 'Caixa & Frente de Loja', storeId: 'store-1' },
  { id: 'dept-3', name: 'Estoque & Operações', storeId: 'store-1' },

  // Loja 2 (Nike Morumbi)
  { id: 'dept-4', name: 'Vendas Running & Performance', storeId: 'store-2' },
  { id: 'dept-2-calcados', name: 'Calçados', storeId: 'store-2', leaderName: 'Líder de Calçados', defaultEntryTime: '10:00', defaultBreakTime: '14:00 - 15:00', defaultExitTime: '19:48' },
  { id: 'dept-5', name: 'Caixa & Atendimento Nike', storeId: 'store-2' },
  { id: 'dept-6', name: 'Estoque & Sneakers', storeId: 'store-2' },

  // Loja 3 (Centauro Barra Shopping)
  { id: 'dept-7', name: 'Vendas Calçados & Esportes', storeId: 'store-3' },
  { id: 'dept-3-calcados', name: 'Calçados', storeId: 'store-3', leaderName: 'Líder de Calçados', defaultEntryTime: '10:00', defaultBreakTime: '14:00 - 15:00', defaultExitTime: '19:48' },
  { id: 'dept-8', name: 'Caixa & Crediário', storeId: 'store-3' },
  { id: 'dept-9', name: 'Logística de Loja', storeId: 'store-3' }
];

const INITIAL_EMPLOYEES: EmployeeInfo[] = [
  // Loja 1 - Centauro Anália Franco (Regime exclusivo 5x2: 1 folga fixa + 1 a escolher pela empresa)
  { id: 'emp-1', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-101', name: 'Carlos Eduardo Lima', role: 'Vendedor Líder', departmentId: 'dept-1', departmentName: 'Vendas & Atendimento', regime: '5x2', entryTime: '10:00', breakTime: '13:00 - 14:00', exitTime: '19:48', preferredWeekdayOff: 1, secondPreferredWeekdayOff: null },
  { id: 'emp-2', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-102', name: 'Mariana Souza Santos', role: 'Vendedora Calçados', departmentId: 'dept-1', departmentName: 'Vendas & Atendimento', regime: '5x2', entryTime: '10:00', breakTime: '13:00 - 14:00', exitTime: '19:48', preferredWeekdayOff: 2, secondPreferredWeekdayOff: null },
  { id: 'emp-3', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-103', name: 'Rafael Torres Mendes', role: 'Assistente de Vendas', departmentId: 'dept-1', departmentName: 'Vendas & Atendimento', regime: '5x2', entryTime: '12:12', breakTime: '17:00 - 18:00', exitTime: '22:00', preferredWeekdayOff: 3, secondPreferredWeekdayOff: null },
  { id: 'emp-4', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-104', name: 'Beatriz Alencar', role: 'Vendedora Vestuário', departmentId: 'dept-1', departmentName: 'Vendas & Atendimento', regime: '5x2', entryTime: '08:00', breakTime: '12:00 - 13:00', exitTime: '17:48', preferredWeekdayOff: 0, secondPreferredWeekdayOff: null },
  
  { id: 'emp-5', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-201', name: 'Juliana Paes Silva', role: 'Operadora de Caixa Líder', departmentId: 'dept-2', departmentName: 'Caixa & Frente de Loja', regime: '5x2', entryTime: '10:00', breakTime: '13:00 - 14:00', exitTime: '19:48', preferredWeekdayOff: 2, secondPreferredWeekdayOff: null },
  { id: 'emp-6', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-202', name: 'Fernanda Rocha', role: 'Operadora de Caixa', departmentId: 'dept-2', departmentName: 'Caixa & Frente de Loja', regime: '5x2', entryTime: '08:00', breakTime: '12:00 - 13:00', exitTime: '17:48', preferredWeekdayOff: 0, secondPreferredWeekdayOff: null },
  { id: 'emp-7', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-203', name: 'Patrícia Costa Ribeiro', role: 'Operadora de Caixa', departmentId: 'dept-2', departmentName: 'Caixa & Frente de Loja', regime: '5x2', entryTime: '12:12', breakTime: '17:00 - 18:00', exitTime: '22:00', preferredWeekdayOff: 4, secondPreferredWeekdayOff: null },

  { id: 'emp-8', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-301', name: 'Camila Santos Gomes', role: 'Estoquista Sênior', departmentId: 'dept-3', departmentName: 'Estoque & Operações', regime: '5x2', entryTime: '08:00', breakTime: '12:00 - 13:00', exitTime: '17:48', preferredWeekdayOff: 0, secondPreferredWeekdayOff: null },
  { id: 'emp-9', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-302', name: 'Gabriel Martins Alves', role: 'Fiscal de Loja', departmentId: 'dept-3', departmentName: 'Estoque & Operações', regime: '5x2', entryTime: '10:00', breakTime: '13:00 - 14:00', exitTime: '19:48', preferredWeekdayOff: 5, secondPreferredWeekdayOff: null },
  { id: 'emp-10', storeId: 'store-1', storeName: 'Centauro - Shopping Anália Franco', matricula: 'SBF-303', name: 'Rodrigo Medeiros', role: 'Gerente de Loja', departmentId: 'dept-3', departmentName: 'Estoque & Operações', regime: '5x2', entryTime: '08:00', breakTime: '12:00 - 13:00', exitTime: '17:48', preferredWeekdayOff: 0, secondPreferredWeekdayOff: null },

  // Loja 2 - Nike Store Morumbi
  { id: 'emp-201', storeId: 'store-2', storeName: 'Nike Store - Shopping Morumbi', matricula: 'NIKE-101', name: 'Lucas Vasconcelos', role: 'Vendedor Running Specialist', departmentId: 'dept-4', departmentName: 'Vendas Running & Performance', regime: '5x2', entryTime: '10:00', breakTime: '13:00 - 14:00', exitTime: '19:48', preferredWeekdayOff: 1, secondPreferredWeekdayOff: null },
  { id: 'emp-202', storeId: 'store-2', storeName: 'Nike Store - Shopping Morumbi', matricula: 'NIKE-102', name: 'Thaís Rezende', role: 'Vendedora Training & Lifestyle', departmentId: 'dept-4', departmentName: 'Vendas Running & Performance', regime: '5x2', entryTime: '08:00', breakTime: '12:00 - 13:00', exitTime: '17:48', preferredWeekdayOff: 0, secondPreferredWeekdayOff: null },
  { id: 'emp-203', storeId: 'store-2', storeName: 'Nike Store - Shopping Morumbi', matricula: 'NIKE-201', name: 'Bruno Oliveira', role: 'Atendente de Caixa Nike', departmentId: 'dept-5', departmentName: 'Caixa & Atendimento Nike', regime: '5x2', entryTime: '12:12', breakTime: '17:00 - 18:00', exitTime: '22:00', preferredWeekdayOff: 3, secondPreferredWeekdayOff: null },
  { id: 'emp-204', storeId: 'store-2', storeName: 'Nike Store - Shopping Morumbi', matricula: 'NIKE-301', name: 'Aline Fontes', role: 'Líder de Estoque & Sneakers', departmentId: 'dept-6', departmentName: 'Estoque & Sneakers', regime: '5x2', entryTime: '10:00', breakTime: '13:00 - 14:00', exitTime: '19:48', preferredWeekdayOff: 4, secondPreferredWeekdayOff: null },
  { id: 'emp-205', storeId: 'store-2', storeName: 'Nike Store - Shopping Morumbi', matricula: 'NIKE-302', name: 'Marcos Vinicius', role: 'Gerente Nike Store', departmentId: 'dept-4', departmentName: 'Vendas Running & Performance', regime: '5x2', entryTime: '08:00', breakTime: '12:00 - 13:00', exitTime: '17:48', preferredWeekdayOff: 0, secondPreferredWeekdayOff: null },

  // Loja 3 - Centauro Barra Shopping
  { id: 'emp-301', storeId: 'store-3', storeName: 'Centauro - Barra Shopping', matricula: 'BARRA-101', name: 'Diego Ferreira', role: 'Vendedor Futebol & Praia', departmentId: 'dept-7', departmentName: 'Vendas Calçados & Esportes', regime: '5x2', entryTime: '10:00', breakTime: '13:00 - 14:00', exitTime: '19:48', preferredWeekdayOff: 2, secondPreferredWeekdayOff: null },
  { id: 'emp-302', storeId: 'store-3', storeName: 'Centauro - Barra Shopping', matricula: 'BARRA-102', name: 'Larissa Manoela Souza', role: 'Operadora de Caixa', departmentId: 'dept-8', departmentName: 'Caixa & Crediário', regime: '5x2', entryTime: '08:00', breakTime: '12:00 - 13:00', exitTime: '17:48', preferredWeekdayOff: 0, secondPreferredWeekdayOff: null },
  { id: 'emp-303', storeId: 'store-3', storeName: 'Centauro - Barra Shopping', matricula: 'BARRA-103', name: 'Renato Silva', role: 'Estoquista de Loja', departmentId: 'dept-9', departmentName: 'Logística de Loja', regime: '5x2', entryTime: '10:00', breakTime: '13:00 - 14:00', exitTime: '19:48', preferredWeekdayOff: 4, secondPreferredWeekdayOff: null }
];

let memoryCache: DatabaseSchema | null = null;
let cachedRuntimeSecret: string | null = null;

function isServerlessEnv(): boolean {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.K_SERVICE);
}

function resolveReadableDbPath(): string | null {
  // Em ambientes serverless (Vercel / Cloud Run), prioriza gravação recente em /tmp se existir
  if (isServerlessEnv() || process.env.NODE_ENV === 'production') {
    if (fs.existsSync(TMP_DB_FILE_PATH)) {
      return TMP_DB_FILE_PATH;
    }
  }
  if (fs.existsSync(DB_FILE_PATH)) {
    return DB_FILE_PATH;
  }
  if (fs.existsSync(TMP_DB_FILE_PATH)) {
    return TMP_DB_FILE_PATH;
  }
  return null;
}

function ensureDataFile(): DatabaseSchema {
  try {
    const readPath = resolveReadableDbPath();

    if (!readPath) {
      // Sem arquivo em disco (ex.: Vercel Serverless sem FS estático): usa JSON empacotado no bundle!
      const bundled = memoryCache ? memoryCache : cloneBundledDatabase();
      memoryCache = bundled;
      return bundled;
    }

    const fileContent = fs.readFileSync(readPath, 'utf-8');
    const parsed: DatabaseSchema = JSON.parse(fileContent);

    // Garantir integridade mínima se o arquivo estiver incompleto
    if (!parsed.stores || !Array.isArray(parsed.stores)) parsed.stores = INITIAL_STORES;
    if (!parsed.departments || !Array.isArray(parsed.departments)) parsed.departments = INITIAL_DEPARTMENTS;
    if (!parsed.employees || !Array.isArray(parsed.employees)) parsed.employees = INITIAL_EMPLOYEES;
    if (!parsed.shifts || !Array.isArray(parsed.shifts)) parsed.shifts = [];
    if (!parsed.auditLogs || !Array.isArray(parsed.auditLogs)) parsed.auditLogs = [];
    if (!parsed.feedbacks || !Array.isArray(parsed.feedbacks)) parsed.feedbacks = [];

    memoryCache = parsed;
    return parsed;
  } catch (err) {
    console.error('Erro ao ler banco de dados em arquivo (data/app_database.json):', err);
    if (!memoryCache) {
      memoryCache = cloneBundledDatabase();
    }
    return memoryCache;
  }
}

function flushToDisk(data: DatabaseSchema): void {
  data.lastUpdated = new Date().toISOString();
  memoryCache = data;
  const serialized = JSON.stringify(data, null, 2);

  // Em ambientes serverless (Vercel), grava direto em /tmp (process.cwd() é somente leitura)
  if (!isServerlessEnv()) {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(DB_FILE_PATH, serialized, 'utf-8');
      return;
    } catch {
      // Fallback para /tmp
    }
  }

  try {
    if (!fs.existsSync(TMP_DATA_DIR)) {
      fs.mkdirSync(TMP_DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(TMP_DB_FILE_PATH, serialized, 'utf-8');
  } catch (err) {
    console.error('Erro ao persistir banco de dados em arquivo:', err);
  }
}

// --- MÉTODOS PÚBLICOS DE ACESSO E PERSISTÊNCIA PERMANENTE ---

export function readDatabase(): DatabaseSchema {
  return ensureDataFile();
}

export function writeDatabase(data: DatabaseSchema): void {
  flushToDisk(data);
}

/**
 * Sincroniza leitura da nuvem (Vercel Storage: KV/Upstash Redis ou Postgres/Neon) antes de consultas/gravações,
 * garantindo que novas lojas, acessos, setores, colaboradores e escalas fiquem disponíveis
 * em todas as instâncias Serverless da Vercel.
 */
export async function ensureCloudHydrated(options?: {
  targetMonth?: string;
  targetMonths?: string[];
  force?: boolean;
  skipCore?: boolean;
  loadAllMonths?: boolean;
  loadAudit?: boolean;
  loadFeedbacks?: boolean;
}): Promise<boolean> {
  const current = ensureDataFile();
  return hydrateDatabaseFromCloud(
    current,
    (merged) => {
      memoryCache = merged;
      if (isServerlessEnv()) {
        try {
          if (!fs.existsSync(TMP_DATA_DIR)) {
            fs.mkdirSync(TMP_DATA_DIR, { recursive: true });
          }
          fs.writeFileSync(TMP_DB_FILE_PATH, JSON.stringify(merged, null, 2), 'utf-8');
        } catch {
          // mantém em memória
        }
      }
    },
    options
  );
}

/**
 * Persiste permanentemente as alterações na Vercel Storage imediatamente após gravações.
 */
export async function syncCloudAfterWrite(options?: {
  syncCore?: boolean;
  shiftMonths?: string[];
  syncAllMonths?: boolean;
  syncAudit?: boolean;
  syncFeedbacks?: boolean;
}): Promise<boolean> {
  const current = ensureDataFile();
  return persistDatabaseToCloud(current, options);
}

export { getCloudSyncStatus, isCloudSyncEnabled };

// LOJAS
export function getPersistedStores(): StoreInfo[] {
  const db = ensureDataFile();
  return db.stores;
}

export function savePersistedStores(stores: StoreInfo[]): void {
  const db = ensureDataFile();
  db.stores = stores;
  flushToDisk(db);
}

// DEPARTAMENTOS
export function getPersistedDepartments(): DepartmentInfo[] {
  const db = ensureDataFile();
  return db.departments;
}

export function savePersistedDepartments(departments: DepartmentInfo[]): void {
  const db = ensureDataFile();
  db.departments = departments;
  flushToDisk(db);
}

// COLABORADORES
export function getPersistedEmployees(): EmployeeInfo[] {
  const db = ensureDataFile();
  return db.employees;
}

export function savePersistedEmployees(employees: EmployeeInfo[]): void {
  const db = ensureDataFile();
  db.employees = employees;
  flushToDisk(db);
}

// TURNOS / ESCALAS
export function getPersistedShifts(): ShiftEntry[] {
  const db = ensureDataFile();
  return db.shifts;
}

export function savePersistedShifts(shifts: ShiftEntry[]): void {
  const db = ensureDataFile();
  db.shifts = shifts;
  flushToDisk(db);
}

// USUÁRIOS E AUTENTICAÇÃO
export function getPersistedUsers(): StoredUser[] {
  const db = ensureDataFile();
  return Array.isArray(db.users) ? db.users : [];
}

export function savePersistedUsers(users: StoredUser[]): void {
  const db = ensureDataFile();
  db.users = users;
  flushToDisk(db);
}

// AUDITORIA / HISTÓRICO DE ALTERAÇÕES (EXCLUSIVO PROGRAMADOR)
const MAX_AUDIT_LOGS = 1000;

export function getPersistedAuditLogs(): AuditLogEntry[] {
  const db = ensureDataFile();
  return Array.isArray(db.auditLogs) ? db.auditLogs : [];
}

export function appendAuditLog(
  input: Omit<AuditLogEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
): AuditLogEntry {
  const db = ensureDataFile();
  const store = input.storeId
    ? db.stores.find((s) => s.id === input.storeId)
    : undefined;

  const entry: AuditLogEntry = {
    id: input.id || `audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    timestamp: input.timestamp || new Date().toISOString(),
    actorEmail: input.actorEmail,
    actorName: input.actorName,
    actorRole: input.actorRole,
    storeId: input.storeId ?? null,
    storeCode: input.storeCode ?? store?.code ?? null,
    storeName: input.storeName ?? store?.name ?? null,
    action: input.action,
    entityName: input.entityName,
    summary: input.summary,
    details: input.details ?? null
  };

  const current = Array.isArray(db.auditLogs) ? db.auditLogs : [];
  db.auditLogs = [entry, ...current].slice(0, MAX_AUDIT_LOGS);
  flushToDisk(db);
  return entry;
}

export function savePersistedAuditLogs(logs: AuditLogEntry[]): void {
  const db = ensureDataFile();
  db.auditLogs = logs.slice(0, MAX_AUDIT_LOGS);
  flushToDisk(db);
}

// FEEDBACKS DE COLABORADORES (COM ASSINATURAS DIGITAIS)
export function getPersistedFeedbacks(): FeedbackEntry[] {
  const db = ensureDataFile();
  return Array.isArray(db.feedbacks) ? db.feedbacks : [];
}

export function savePersistedFeedbacks(feedbacks: FeedbackEntry[]): void {
  const db = ensureDataFile();
  db.feedbacks = feedbacks;
  flushToDisk(db);
}

export function getOrCreateAuthSecret(): string {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) {
    return process.env.AUTH_SECRET;
  }
  if (cachedRuntimeSecret) {
    return cachedRuntimeSecret;
  }
  // Em ambientes serverless (Vercel / Cloud Run), múltiplas instâncias precisam da mesma chave
  // determinística para validar cookies de sessão caso AUTH_SECRET não tenha sido configurado.
  if (isServerlessEnv() || process.env.NODE_ENV === 'production') {
    cachedRuntimeSecret = crypto
      .createHash('sha256')
      .update('sbf-auth:grupo-sbf-escala-5x2-serverless-session-key-v1')
      .digest('hex');
    return cachedRuntimeSecret as string;
  }
  for (const candidate of [AUTH_SECRET_FILE_PATH, TMP_AUTH_SECRET_FILE_PATH]) {
    try {
      if (fs.existsSync(candidate)) {
        const stored = fs.readFileSync(candidate, 'utf-8').trim();
        if (stored.length >= 16) {
          cachedRuntimeSecret = stored;
          return stored;
        }
      }
    } catch {
      // ignora erro de leitura
    }
  }
  const secret: string = crypto.randomBytes(32).toString('hex');
  cachedRuntimeSecret = secret;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(AUTH_SECRET_FILE_PATH, secret, 'utf-8');
  } catch {
    try {
      if (!fs.existsSync(TMP_DATA_DIR)) fs.mkdirSync(TMP_DATA_DIR, { recursive: true });
      fs.writeFileSync(TMP_AUTH_SECRET_FILE_PATH, secret, 'utf-8');
    } catch {
      // mantém em memória
    }
  }
  return secret;
}
