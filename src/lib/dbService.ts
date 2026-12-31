import { getPrismaClient, disablePrismaClient } from './prisma';
import { isCloudSyncEnabled } from './cloudStorage';
import {
  DepartmentInfo,
  EmployeeInfo,
  FeedbackEntry,
  ShiftEntry,
  ShiftStatus,
  StoreInfo,
  ScheduleRegime
} from './types';
import type { ShiftStatus as PrismaShiftStatus } from '@prisma/client';
import {
  getPersistedStores,
  savePersistedStores,
  getPersistedDepartments,
  savePersistedDepartments,
  getPersistedEmployees,
  savePersistedEmployees,
  getPersistedShifts,
  savePersistedShifts,
  getPersistedFeedbacks,
  savePersistedFeedbacks,
  getPersistedUsers,
  savePersistedUsers
} from './fileStorage';

let dbAvailableCache: boolean | null = null;
let lastDbCheck = 0;
const DB_CHECK_INTERVAL_MS = 300000; // revalida a cada 5 min

/**
 * Verifica se a conexão com o banco Prisma está disponível com cache e timeout rápido.
 * Se falhar, desconecta o cliente para não manter sockets abertos em Serverless Functions.
 */
async function isDbAvailable(): Promise<boolean> {
  // Quando a persistência centralizada na nuvem (sbf_app_state via Vercel Postgres/Neon ou Vercel KV/Upstash)
  // está ativa, ela é a fonte única de verdade para todas as entidades (incluindo displayOrder, workSector,
  // leaderName, feedbacks e turnos customizados), evitando split-brain com tabelas Prisma parciais.
  if (isCloudSyncEnabled()) {
    dbAvailableCache = false;
    lastDbCheck = Date.now();
    return false;
  }

  const prisma = getPrismaClient();
  if (!prisma) {
    dbAvailableCache = false;
    lastDbCheck = Date.now();
    return false;
  }
  const now = Date.now();
  if (dbAvailableCache !== null && now - lastDbCheck < DB_CHECK_INTERVAL_MS) {
    return dbAvailableCache;
  }
  try {
    const checkPromise = prisma.$queryRaw`SELECT 1`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('db-timeout')), 1500);
    });
    await Promise.race([checkPromise, timeoutPromise]);
    if (timer) clearTimeout(timer);
    dbAvailableCache = true;
    lastDbCheck = now;
    return true;
  } catch {
    dbAvailableCache = false;
    lastDbCheck = now;
    void disablePrismaClient();
    return false;
  }
}

function resolveSecondOffDay(pref1: number, second?: number | null): number | null {
  if (second === null || second === undefined) {
    return null; // 2ª folga a escolher pela empresa (automática/dinâmica)
  }
  if (Number.isInteger(second) && second >= 0 && second <= 6 && second !== pref1) {
    return second;
  }
  return null;
}

// --- GERENCIAMENTO DE LOJAS / FILIAIS (PERSISTÊNCIA PERMANENTE EM ARQUIVO / BANCO) ---

export async function getStores(): Promise<StoreInfo[]> {
  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const stores = await (prisma as any).store.findMany({
        orderBy: { name: 'asc' },
        include: { _count: { select: { employees: true, departments: true } } }
      });
      if (stores && stores.length > 0) {
        return stores.map((s: any) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          brand: s.brand,
          city: s.city,
          departmentsCount: s._count?.departments || 0,
          employeesCount: s._count?.employees || 0
        }));
      }
    } catch (e) {
      console.warn('Erro ao consultar lojas no Prisma, usando arquivo permanente:', e);
    }
  }

  // Fallback e armazenamento permanente em arquivo (data/app_database.json)
  const stores = getPersistedStores();
  const depts = getPersistedDepartments();
  const emps = getPersistedEmployees();

  return stores.map((s) => ({
    ...s,
    departmentsCount: depts.filter((d) => d.storeId === s.id).length,
    employeesCount: emps.filter((e) => e.storeId === s.id).length
  }));
}

export async function getStoreById(id: string): Promise<StoreInfo | null> {
  const stores = await getStores();
  return stores.find((s) => s.id === id) || null;
}

export async function createStore(data: {
  code: string;
  name: string;
  brand?: 'Centauro' | 'Nike' | 'Adidas' | 'Fisia' | 'Grupo SBF';
  city?: string;
}): Promise<StoreInfo> {
  const brand = data.brand || 'Centauro';
  const city = data.city || 'São Paulo - SP';
  const newStore: StoreInfo = {
    id: `store-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    code: data.code.trim().toUpperCase(),
    name: data.name.trim(),
    brand,
    city
  };

  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const created = await (prisma as any).store.create({
        data: {
          code: newStore.code,
          name: newStore.name,
          brand: newStore.brand,
          city: newStore.city,
          departments: {
            create: [
              { name: 'Vendas & Atendimento' },
              { name: 'Calçados' },
              { name: 'Caixa & Frente de Loja' },
              { name: 'Estoque & Operações' }
            ]
          }
        }
      });
      newStore.id = created.id;
    } catch (e) {
      console.warn('Erro ao criar loja no Prisma, salvando em arquivo permanente:', e);
    }
  }

  // Gravação permanente em disco
  const stores = getPersistedStores();
  stores.push(newStore);
  savePersistedStores(stores);

  // Criar setores padrão completos para a nova loja e gravar em disco
  const depts = getPersistedDepartments();
  const baseTs = Date.now();
  depts.push(
    {
      id: `dept-${baseTs}-1`,
      name: 'Autosserviço',
      storeId: newStore.id,
      defaultEntryTime: '09:50',
      defaultBreakTime: '14:00 - 15:00',
      defaultExitTime: '19:05'
    },
    {
      id: `dept-${baseTs}-calcados`,
      name: 'Calçados',
      storeId: newStore.id,
      leaderName: 'Líder de Calçados',
      defaultEntryTime: '09:50',
      defaultBreakTime: '14:00 - 15:00',
      defaultExitTime: '19:05'
    },
    {
      id: `dept-${baseTs}-estoque`,
      name: 'Estoque',
      storeId: newStore.id,
      defaultEntryTime: '08:50',
      defaultBreakTime: '13:00 - 14:00',
      defaultExitTime: '18:05'
    },
    {
      id: `dept-${baseTs}-vm`,
      name: 'VM',
      storeId: newStore.id,
      defaultEntryTime: '08:50',
      defaultBreakTime: '13:00 - 14:00',
      defaultExitTime: '18:05'
    },
    {
      id: `dept-${baseTs}-2`,
      name: 'Caixa & Frente de Loja',
      storeId: newStore.id,
      defaultEntryTime: '13:27',
      defaultBreakTime: '17:00 - 18:00',
      defaultExitTime: '22:30'
    }
  );
  savePersistedDepartments(depts);

  return newStore;
}

export async function updateStore(
  id: string,
  data: {
    code?: string;
    name?: string;
    brand?: 'Centauro' | 'Nike' | 'Adidas' | 'Fisia' | 'Grupo SBF';
    city?: string;
  }
): Promise<StoreInfo | null> {
  const stores = getPersistedStores();
  const idx = stores.findIndex((s) => s.id === id);
  if (idx === -1) return null;

  const current = stores[idx];
  const updated: StoreInfo = {
    ...current,
    code: data.code !== undefined && data.code.trim() ? data.code.trim().toUpperCase() : current.code,
    name: data.name !== undefined && data.name.trim() ? data.name.trim() : current.name,
    brand: data.brand || current.brand,
    city: data.city !== undefined && data.city.trim() ? data.city.trim() : current.city
  };

  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      await (prisma as any).store.update({
        where: { id },
        data: {
          code: updated.code,
          name: updated.name,
          brand: updated.brand,
          city: updated.city
        }
      });
    } catch (e) {
      console.warn('Erro ao atualizar loja no Prisma, salvando no armazenamento persistido:', e);
    }
  }

  stores[idx] = updated;
  savePersistedStores(stores);

  // Sincronizar storeName nos colaboradores da loja
  const emps = getPersistedEmployees();
  let empsChanged = false;
  for (let i = 0; i < emps.length; i++) {
    if (emps[i].storeId === id && emps[i].storeName !== updated.name) {
      emps[i] = { ...emps[i], storeName: updated.name };
      empsChanged = true;
    }
  }
  if (empsChanged) savePersistedEmployees(emps);

  // Sincronizar storeCode e storeName nas contas de acesso vinculadas a esta loja
  const users = getPersistedUsers();
  let usersChanged = false;
  for (let i = 0; i < users.length; i++) {
    if (users[i].role === 'STORE_USER' && users[i].storeId === id) {
      if (users[i].storeCode !== updated.code || users[i].storeName !== updated.name) {
        users[i] = {
          ...users[i],
          storeCode: updated.code,
          storeName: updated.name
        };
        usersChanged = true;
      }
    }
  }
  if (usersChanged) savePersistedUsers(users);

  // Sincronizar storeCode e storeName nos feedbacks da loja
  const feedbacks = getPersistedFeedbacks();
  let fbChanged = false;
  for (let i = 0; i < feedbacks.length; i++) {
    if (feedbacks[i].storeId === id) {
      if (feedbacks[i].storeCode !== updated.code || feedbacks[i].storeName !== updated.name) {
        feedbacks[i] = {
          ...feedbacks[i],
          storeCode: updated.code,
          storeName: updated.name
        };
        fbChanged = true;
      }
    }
  }
  if (fbChanged) savePersistedFeedbacks(feedbacks);

  const depts = getPersistedDepartments();
  return {
    ...updated,
    departmentsCount: depts.filter((d) => d.storeId === id).length,
    employeesCount: emps.filter((e) => e.storeId === id).length
  };
}

export async function deleteStore(id: string): Promise<{
  deleted: boolean;
  removedStore?: StoreInfo;
  removedDepartmentsCount: number;
  removedEmployeesCount: number;
}> {
  const stores = getPersistedStores();
  const target = stores.find((s) => s.id === id);
  if (!target) {
    return { deleted: false, removedDepartmentsCount: 0, removedEmployeesCount: 0 };
  }

  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      await (prisma as any).store.delete({ where: { id } });
    } catch (e) {
      console.warn('Erro ao excluir loja no Prisma, removendo do armazenamento persistido:', e);
    }
  }

  const nextStores = stores.filter((s) => s.id !== id);
  savePersistedStores(nextStores);

  const allDepts = getPersistedDepartments();
  const nextDepts = allDepts.filter((d) => d.storeId !== id);
  const removedDepartmentsCount = allDepts.length - nextDepts.length;
  savePersistedDepartments(nextDepts);

  const allEmps = getPersistedEmployees();
  const removedEmpIds = new Set(allEmps.filter((e) => e.storeId === id).map((e) => e.id));
  const nextEmps = allEmps.filter((e) => e.storeId !== id);
  savePersistedEmployees(nextEmps);

  if (removedEmpIds.size > 0) {
    const nextShifts = getPersistedShifts().filter((s) => !removedEmpIds.has(s.employeeId));
    savePersistedShifts(nextShifts);
  }

  const allFeedbacks = getPersistedFeedbacks();
  const nextFeedbacks = allFeedbacks.filter((f) => f.storeId !== id);
  if (nextFeedbacks.length !== allFeedbacks.length) {
    savePersistedFeedbacks(nextFeedbacks);
  }

  // Remove somente acessos de loja vinculados a esta unidade (nunca remove SUPER_ADMIN)
  const allUsers = getPersistedUsers();
  const nextUsers = allUsers.filter(
    (u) => !(u.role === 'STORE_USER' && u.storeId === id)
  );
  if (nextUsers.length !== allUsers.length) {
    savePersistedUsers(nextUsers);
  }

  return {
    deleted: true,
    removedStore: target,
    removedDepartmentsCount,
    removedEmployeesCount: removedEmpIds.size
  };
}

// --- GERENCIAMENTO DE DEPARTAMENTOS / SETORES ---

export async function getDepartments(storeId?: string): Promise<DepartmentInfo[]> {
  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const depts = await prisma.department.findMany({
        where: storeId ? ({ storeId } as any) : undefined,
        orderBy: { name: 'asc' },
        include: { employees: true }
      });
      if (depts.length > 0) {
        return depts.map((d: any) => ({
          id: d.id,
          name: d.name,
          storeId: d.storeId,
          employees: d.employees.map((e: any) => {
            const pref1 = e.preferredWeekdayOff ?? 0;
            return {
              id: e.id,
              matricula: e.matricula,
              name: e.name,
              role: e.role,
              storeId: e.storeId,
              departmentId: e.departmentId,
              regime: '5x2' as ScheduleRegime,
              consecutiveSundays: e.consecutiveSundays,
              currentWorkStreak: e.currentWorkStreak,
              preferredWeekdayOff: pref1,
              secondPreferredWeekdayOff: resolveSecondOffDay(pref1, e.secondPreferredWeekdayOff)
            };
          })
        }));
      }
    } catch (e) {
      console.warn('Erro ao consultar departamentos via Prisma, usando arquivo permanente:', e);
    }
  }

  const depts = getPersistedDepartments();
  if (storeId) {
    return depts.filter((d) => d.storeId === storeId);
  }
  return depts;
}

export async function createDepartment(data: {
  id?: string;
  name: string;
  storeId: string;
  leaderName?: string | null;
  defaultEntryTime?: string | null;
  defaultBreakTime?: string | null;
  defaultExitTime?: string | null;
}): Promise<DepartmentInfo> {
  const newDept: DepartmentInfo = {
    id: data.id || `dept-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    name: data.name.trim(),
    storeId: data.storeId,
    leaderName: data.leaderName?.trim() || null,
    defaultEntryTime: data.defaultEntryTime?.trim() || null,
    defaultBreakTime: data.defaultBreakTime?.trim() || null,
    defaultExitTime: data.defaultExitTime?.trim() || null
  };

  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const created = await prisma.department.create({
        data: {
          name: newDept.name,
          storeId: newDept.storeId
        }
      });
      newDept.id = created.id;
    } catch (e) {
      console.warn('Erro ao criar departamento no Prisma, salvando em arquivo permanente:', e);
    }
  }

  const depts = getPersistedDepartments();
  depts.push(newDept);
  savePersistedDepartments(depts);
  return newDept;
}

export async function updateDepartment(
  id: string,
  data: Partial<{
    name: string;
    leaderName: string | null;
    defaultEntryTime: string | null;
    defaultBreakTime: string | null;
    defaultExitTime: string | null;
  }>,
  options?: {
    memberIds?: string[];
    applyHoursToMembers?: boolean;
  }
): Promise<DepartmentInfo | null> {
  const depts = getPersistedDepartments();
  const idx = depts.findIndex((d) => d.id === id);
  if (idx === -1) return null;

  const current = depts[idx];
  const updated: DepartmentInfo = {
    ...current,
    name: data.name !== undefined && data.name.trim() ? data.name.trim() : current.name,
    leaderName:
      data.leaderName !== undefined ? (data.leaderName ? data.leaderName.trim() : null) : current.leaderName,
    defaultEntryTime:
      data.defaultEntryTime !== undefined
        ? data.defaultEntryTime
          ? data.defaultEntryTime.trim()
          : null
        : current.defaultEntryTime,
    defaultBreakTime:
      data.defaultBreakTime !== undefined
        ? data.defaultBreakTime
          ? data.defaultBreakTime.trim()
          : null
        : current.defaultBreakTime,
    defaultExitTime:
      data.defaultExitTime !== undefined
        ? data.defaultExitTime
          ? data.defaultExitTime.trim()
          : null
        : current.defaultExitTime
  };

  depts[idx] = updated;
  savePersistedDepartments(depts);

  // Atualizar nome do departamento e vínculo dos colaboradores desta loja
  const emps = getPersistedEmployees();
  let empsChanged = false;

  if (options?.memberIds && Array.isArray(options.memberIds)) {
    const memberSet = new Set(options.memberIds);
    // Fallback para colaboradores removidos deste time: primeiro outro time da mesma loja
    const fallbackDept = depts.find((d) => d.storeId === updated.storeId && d.id !== updated.id);

    for (let i = 0; i < emps.length; i++) {
      const emp = emps[i];
      if (emp.storeId !== updated.storeId) continue;

      if (memberSet.has(emp.id)) {
        const nextEmp: EmployeeInfo = {
          ...emp,
          departmentId: updated.id,
          departmentName: updated.name
        };
        if (options.applyHoursToMembers) {
          if (updated.defaultEntryTime) nextEmp.entryTime = updated.defaultEntryTime;
          if (updated.defaultBreakTime) nextEmp.breakTime = updated.defaultBreakTime;
          if (updated.defaultExitTime) nextEmp.exitTime = updated.defaultExitTime;
        }
        emps[i] = nextEmp;
        empsChanged = true;
      } else if (emp.departmentId === updated.id && fallbackDept) {
        emps[i] = {
          ...emp,
          departmentId: fallbackDept.id,
          departmentName: fallbackDept.name
        };
        empsChanged = true;
      }
    }
  } else {
    // Apenas sincronizar o nome do time nos colaboradores já vinculados
    for (let i = 0; i < emps.length; i++) {
      if (emps[i].departmentId === updated.id && emps[i].departmentName !== updated.name) {
        emps[i] = { ...emps[i], departmentName: updated.name };
        empsChanged = true;
      }
    }
  }

  if (empsChanged) {
    savePersistedEmployees(emps);
  }

  return updated;
}

// --- GERENCIAMENTO DE COLABORADORES ---

export async function getEmployees(storeId?: string, departmentId?: string): Promise<EmployeeInfo[]> {
  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const emps = await prisma.employee.findMany({
        where: {
          ...(departmentId ? { departmentId } : {}),
          ...(storeId ? ({ storeId } as any) : {})
        },
        include: { department: true },
        orderBy: { name: 'asc' }
      });
      if (emps.length > 0) {
        return emps.map((e: any) => {
          const pref1 = e.preferredWeekdayOff ?? 0;
          return {
            id: e.id,
            matricula: e.matricula,
            name: e.name,
            role: e.role,
            workSector: e.workSector || null,
            storeId: e.storeId,
            departmentId: e.departmentId,
            departmentName: e.department.name,
            regime: '5x2' as ScheduleRegime,
            entryTime: e.entryTime || '08:00',
            breakTime: e.breakTime || '12:00 - 13:00',
            exitTime: e.exitTime || '17:48',
            consecutiveSundays: e.consecutiveSundays,
            currentWorkStreak: e.currentWorkStreak,
            preferredWeekdayOff: pref1,
            secondPreferredWeekdayOff: resolveSecondOffDay(pref1, e.secondPreferredWeekdayOff)
          };
        });
      }
    } catch (e) {
      console.warn('Erro ao consultar colaboradores via Prisma, usando arquivo permanente:', e);
    }
  }

  let list = getPersistedEmployees();
  if (storeId) {
    list = list.filter((e) => e.storeId === storeId);
  }
  if (departmentId) {
    list = list.filter((e) => e.departmentId === departmentId);
  }
  const hasAnyOrder = list.some((e) => typeof e.displayOrder === 'number');
  if (hasAnyOrder) {
    list = [...list].sort((a, b) => {
      const oa = typeof a.displayOrder === 'number' ? a.displayOrder : Number.MAX_SAFE_INTEGER;
      const ob = typeof b.displayOrder === 'number' ? b.displayOrder : Number.MAX_SAFE_INTEGER;
      return oa - ob;
    });
  }
  return list.map((e) => {
    const pref1 = e.preferredWeekdayOff ?? 0;
    return {
      ...e,
      regime: '5x2' as ScheduleRegime,
      entryTime: e.entryTime || '08:00',
      breakTime: e.breakTime || '12:00 - 13:00',
      exitTime: e.exitTime || '17:48',
      preferredWeekdayOff: pref1,
      secondPreferredWeekdayOff: resolveSecondOffDay(pref1, e.secondPreferredWeekdayOff)
    };
  });
}

export async function createEmployee(data: {
  id?: string;
  name: string;
  matricula: string;
  role?: string | null;
  workSector?: string | null;
  storeId?: string;
  departmentId?: string;
  regime?: ScheduleRegime;
  entryTime?: string;
  breakTime?: string;
  exitTime?: string;
  preferredWeekdayOff?: number;
  secondPreferredWeekdayOff?: number | null;
}): Promise<EmployeeInfo> {
  const stores = getPersistedStores();
  const depts = getPersistedDepartments();

  const targetStoreId = data.storeId || stores[0]?.id || 'store-1';
  const availableDepts = depts.filter((d) => d.storeId === targetStoreId);
  const targetDeptId = data.departmentId || availableDepts[0]?.id || depts[0]?.id || 'dept-1';
  const store = stores.find((s) => s.id === targetStoreId);
  const dept = depts.find((d) => d.id === targetDeptId);

  const finalRegime: ScheduleRegime = '5x2';
  const entryTime = data.entryTime?.trim() || '08:00';
  const breakTime = data.breakTime?.trim() || '12:00 - 13:00';
  const exitTime = data.exitTime?.trim() || '17:48';
  const pref1 = data.preferredWeekdayOff !== undefined ? data.preferredWeekdayOff : 0;
  const pref2 = resolveSecondOffDay(pref1, data.secondPreferredWeekdayOff);

  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const created = await (prisma.employee as any).create({
        data: {
          name: data.name,
          matricula: data.matricula,
          role: data.role || null,
          workSector: data.workSector || null,
          storeId: targetStoreId,
          departmentId: targetDeptId,
          regime: finalRegime,
          entryTime,
          breakTime,
          exitTime,
          preferredWeekdayOff: pref1,
          secondPreferredWeekdayOff: pref2
        },
        include: { department: true }
      });
      return {
        id: created.id,
        matricula: created.matricula,
        name: created.name,
        role: created.role,
        workSector: created.workSector || data.workSector || null,
        storeId: created.storeId,
        storeName: store?.name,
        departmentId: created.departmentId,
        departmentName: created.department?.name,
        regime: '5x2',
        entryTime: created.entryTime || entryTime,
        breakTime: created.breakTime || breakTime,
        exitTime: created.exitTime || exitTime,
        consecutiveSundays: created.consecutiveSundays,
        currentWorkStreak: created.currentWorkStreak,
        preferredWeekdayOff: created.preferredWeekdayOff ?? pref1,
        secondPreferredWeekdayOff: created.secondPreferredWeekdayOff ?? pref2
      };
    } catch (e) {
      console.warn('Erro ao criar colaborador no Prisma, salvando em arquivo permanente:', e);
    }
  }

  const emps = getPersistedEmployees();
  const newEmp: EmployeeInfo = {
    id: data.id || `emp-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    matricula: data.matricula,
    name: data.name,
    role: data.role || null,
    workSector: data.workSector || null,
    storeId: targetStoreId,
    storeName: store?.name || 'Loja Principal SBF',
    departmentId: targetDeptId,
    departmentName: dept?.name || 'Equipe Geral',
    regime: finalRegime,
    entryTime,
    breakTime,
    exitTime,
    preferredWeekdayOff: pref1,
    secondPreferredWeekdayOff: pref2,
    consecutiveSundays: 0,
    currentWorkStreak: 0
  };

  emps.push(newEmp);
  savePersistedEmployees(emps);
  return newEmp;
}

export async function deleteEmployee(id: string): Promise<boolean> {
  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      await prisma.employee.delete({
        where: { id }
      });
      return true;
    } catch (e) {
      console.warn('Erro ao deletar colaborador no Prisma, removendo de arquivo permanente:', e);
    }
  }

  let emps = getPersistedEmployees();
  const initialLen = emps.length;
  emps = emps.filter((e) => e.id !== id);
  savePersistedEmployees(emps);

  const shifts = getPersistedShifts().filter((s) => s.employeeId !== id);
  savePersistedShifts(shifts);

  return emps.length < initialLen;
}

export async function updateEmployee(
  id: string,
  data: Partial<{
    name: string;
    matricula: string;
    role: string | null;
    workSector: string | null;
    storeId: string;
    departmentId: string;
    regime: ScheduleRegime;
    entryTime: string;
    breakTime: string;
    exitTime: string;
    preferredWeekdayOff: number;
    secondPreferredWeekdayOff: number | null;
  }>
): Promise<EmployeeInfo | null> {
  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const updateData: any = {
        name: data.name,
        matricula: data.matricula,
        role: data.role,
        workSector: data.workSector,
        storeId: data.storeId,
        departmentId: data.departmentId,
        regime: '5x2',
        preferredWeekdayOff: data.preferredWeekdayOff,
        secondPreferredWeekdayOff: data.secondPreferredWeekdayOff
      };
      if (data.entryTime !== undefined) updateData.entryTime = data.entryTime;
      if (data.breakTime !== undefined) updateData.breakTime = data.breakTime;
      if (data.exitTime !== undefined) updateData.exitTime = data.exitTime;

      const updated = await (prisma.employee as any).update({
        where: { id },
        data: updateData,
        include: { department: true }
      });
      const stores = getPersistedStores();
      const store = stores.find((s) => s.id === updated.storeId);
      const pref1 = updated.preferredWeekdayOff ?? 0;
      return {
        id: updated.id,
        matricula: updated.matricula,
        name: updated.name,
        role: updated.role,
        workSector: updated.workSector !== undefined ? updated.workSector : (data.workSector ?? null),
        storeId: updated.storeId,
        storeName: store?.name,
        departmentId: updated.departmentId,
        departmentName: updated.department?.name,
        regime: '5x2',
        entryTime: updated.entryTime || data.entryTime || '08:00',
        breakTime: updated.breakTime || data.breakTime || '12:00 - 13:00',
        exitTime: updated.exitTime || data.exitTime || '17:48',
        consecutiveSundays: updated.consecutiveSundays,
        currentWorkStreak: updated.currentWorkStreak,
        preferredWeekdayOff: pref1,
        secondPreferredWeekdayOff: resolveSecondOffDay(pref1, updated.secondPreferredWeekdayOff)
      };
    } catch (e) {
      console.warn('Erro ao atualizar colaborador no Prisma, atualizando em arquivo permanente:', e);
    }
  }

  const emps = getPersistedEmployees();
  const index = emps.findIndex((e) => e.id === id);
  if (index === -1) return null;

  const current = emps[index];
  const stores = getPersistedStores();
  const depts = getPersistedDepartments();

  const dept = data.departmentId
    ? depts.find((d) => d.id === data.departmentId)
    : undefined;
  const store = data.storeId
    ? stores.find((s) => s.id === data.storeId)
    : undefined;

  const nextPref1 =
    data.preferredWeekdayOff !== undefined
      ? data.preferredWeekdayOff
      : current.preferredWeekdayOff ?? 0;
  const nextPref2 = resolveSecondOffDay(
    nextPref1,
    data.secondPreferredWeekdayOff !== undefined
      ? data.secondPreferredWeekdayOff
      : current.secondPreferredWeekdayOff
  );

  const updated: EmployeeInfo = {
    ...current,
    name: data.name !== undefined ? data.name : current.name,
    matricula: data.matricula !== undefined ? data.matricula : current.matricula,
    role: data.role !== undefined ? data.role : current.role,
    workSector: data.workSector !== undefined ? data.workSector : (current.workSector ?? null),
    storeId: data.storeId !== undefined ? data.storeId : current.storeId,
    storeName: store ? store.name : current.storeName,
    departmentId: data.departmentId !== undefined ? data.departmentId : current.departmentId,
    departmentName: dept ? dept.name : current.departmentName,
    regime: '5x2',
    entryTime: data.entryTime !== undefined ? data.entryTime : (current.entryTime || '08:00'),
    breakTime: data.breakTime !== undefined ? data.breakTime : (current.breakTime || '12:00 - 13:00'),
    exitTime: data.exitTime !== undefined ? data.exitTime : (current.exitTime || '17:48'),
    preferredWeekdayOff: nextPref1,
    secondPreferredWeekdayOff: nextPref2
  };

  emps[index] = updated;
  savePersistedEmployees(emps);
  return updated;
}

export async function reorderEmployees(
  orderedIds: string[],
  storeId?: string
): Promise<EmployeeInfo[]> {
  const emps = getPersistedEmployees();
  const orderMap = new Map<string, number>();
  orderedIds.forEach((id, idx) => orderMap.set(id, idx));

  let nextOrder = orderedIds.length;
  const updatedAll = emps.map((emp) => {
    if (storeId && emp.storeId !== storeId) return emp;
    const pos = orderMap.get(emp.id);
    if (pos !== undefined) {
      return { ...emp, displayOrder: pos };
    }
    return { ...emp, displayOrder: nextOrder++ };
  });

  // Reordenar também o array persistido dentro da loja para manter ordem consistente em todas as leituras
  const storeGroup: EmployeeInfo[] = [];
  const otherGroup: EmployeeInfo[] = [];
  for (const emp of updatedAll) {
    if (!storeId || emp.storeId === storeId) {
      storeGroup.push(emp);
    } else {
      otherGroup.push(emp);
    }
  }
  storeGroup.sort((a, b) => (a.displayOrder ?? 99999) - (b.displayOrder ?? 99999));

  savePersistedEmployees([...otherGroup, ...storeGroup]);
  return storeGroup;
}

// --- GERENCIAMENTO DE TURNOS / ESCALAS ---

export async function getShiftsForMonth(
  year: number,
  month: number,
  storeId?: string,
  departmentId?: string
): Promise<ShiftEntry[]> {
  const startDate = new Date(Date.UTC(year, month - 1, 1));
  const endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59));

  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startStr = `${year}-${String(month).padStart(2, '0')}-01`;
  const endStr = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const shifts = await prisma.shiftSchedule.findMany({
        where: {
          date: {
            gte: startDate,
            lte: endDate
          },
          employee:
            departmentId || storeId
              ? {
                ...(departmentId ? { departmentId } : {}),
                ...(storeId ? { storeId } : {})
              }
              : undefined
        },
        include: {
          employee: {
            select: { id: true, name: true, departmentId: true }
          }
        }
      });

      if (shifts.length > 0) {
        return shifts.map((s: any) => ({
          id: s.id,
          employeeId: s.employeeId,
          date: s.date.toISOString().slice(0, 10),
          status: s.status as ShiftStatus,
          notes: s.notes,
          entryTime: s.entryTime ?? null,
          breakTime: s.breakTime ?? null,
          exitTime: s.exitTime ?? null,
          workSector: s.workSector ?? null
        }));
      }
    } catch (e) {
      console.warn('Erro ao consultar turnos via Prisma, usando arquivo permanente:', e);
    }
  }

  // Filtrar shifts persistidos
  const shifts = getPersistedShifts();
  const emps = getPersistedEmployees();

  return shifts.filter((s) => {
    const isDateInRange = s.date >= startStr && s.date <= endStr;
    if (!isDateInRange) return false;
    const emp = emps.find((e) => e.id === s.employeeId);
    if (storeId && emp?.storeId !== storeId) return false;
    if (departmentId && emp?.departmentId !== departmentId) return false;
    return true;
  });
}

export async function saveOrUpdateShift(
  employeeId: string,
  date: string,
  status: ShiftStatus,
  notes?: string | null,
  customHours?: {
    entryTime?: string | null;
    breakTime?: string | null;
    exitTime?: string | null;
    workSector?: string | null;
  }
): Promise<ShiftEntry> {
  const dateObj = new Date(`${date}T00:00:00.000Z`);
  const isWork = status === 'TRABALHO';
  const normEntry = isWork && customHours?.entryTime?.trim() ? customHours.entryTime.trim() : null;
  const normBreak = isWork && customHours?.breakTime?.trim() ? customHours.breakTime.trim() : null;
  const normExit = isWork && customHours?.exitTime?.trim() ? customHours.exitTime.trim() : null;
  const normSector = isWork && customHours?.workSector?.trim() ? customHours.workSector.trim() : null;

  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const updated = await (prisma.shiftSchedule as any).upsert({
        where: {
          employeeId_date: {
            employeeId,
            date: dateObj
          }
        },
        update: {
          status: status as unknown as PrismaShiftStatus,
          notes,
          entryTime: normEntry,
          breakTime: normBreak,
          exitTime: normExit,
          workSector: normSector
        },
        create: {
          employeeId,
          date: dateObj,
          status: status as unknown as PrismaShiftStatus,
          notes,
          entryTime: normEntry,
          breakTime: normBreak,
          exitTime: normExit,
          workSector: normSector
        }
      });

      return {
        id: updated.id,
        employeeId: updated.employeeId,
        date: updated.date.toISOString().slice(0, 10),
        status: updated.status as ShiftStatus,
        notes: updated.notes,
        entryTime: updated.entryTime ?? normEntry,
        breakTime: updated.breakTime ?? normBreak,
        exitTime: updated.exitTime ?? normExit,
        workSector: updated.workSector ?? normSector
      };
    } catch (e) {
      console.warn('Erro ao salvar turno no Prisma, persistindo em arquivo permanente:', e);
    }
  }

  // Atualizar arquivo permanente (disco)
  const shifts = getPersistedShifts();
  const index = shifts.findIndex((s) => s.employeeId === employeeId && s.date === date);
  const entry: ShiftEntry = {
    id: index >= 0 ? shifts[index].id : `shift-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    employeeId,
    date,
    status,
    notes,
    entryTime: normEntry,
    breakTime: normBreak,
    exitTime: normExit,
    workSector: normSector
  };

  if (index >= 0) {
    shifts[index] = entry;
  } else {
    shifts.push(entry);
  }

  savePersistedShifts(shifts);
  return entry;
}

export async function saveBatchShifts(shifts: ShiftEntry[]): Promise<void> {
  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      for (const shift of shifts) {
        const dateObj = new Date(`${shift.date}T00:00:00.000Z`);
        const isWork = shift.status === 'TRABALHO';
        const normEntry = isWork && shift.entryTime?.trim() ? shift.entryTime.trim() : null;
        const normBreak = isWork && shift.breakTime?.trim() ? shift.breakTime.trim() : null;
        const normExit = isWork && shift.exitTime?.trim() ? shift.exitTime.trim() : null;
        const normSector = isWork && shift.workSector?.trim() ? shift.workSector.trim() : null;
        await (prisma.shiftSchedule as any).upsert({
          where: {
            employeeId_date: {
              employeeId: shift.employeeId,
              date: dateObj
            }
          },
          update: {
            status: shift.status as unknown as PrismaShiftStatus,
            notes: shift.notes,
            entryTime: normEntry,
            breakTime: normBreak,
            exitTime: normExit,
            workSector: normSector
          },
          create: {
            employeeId: shift.employeeId,
            date: dateObj,
            status: shift.status as unknown as PrismaShiftStatus,
            notes: shift.notes,
            entryTime: normEntry,
            breakTime: normBreak,
            exitTime: normExit,
            workSector: normSector
          }
        });
      }
      return;
    } catch (e) {
      console.warn('Erro no batch save do Prisma, salvando em arquivo permanente:', e);
    }
  }

  // Atualizar arquivo permanente em disco
  const allShifts = getPersistedShifts();
  for (const newShift of shifts) {
    const idx = allShifts.findIndex(
      (s) => s.employeeId === newShift.employeeId && s.date === newShift.date
    );
    if (idx >= 0) {
      allShifts[idx] = { ...allShifts[idx], ...newShift };
    } else {
      allShifts.push({
        ...newShift,
        id: newShift.id || `shift-${Date.now()}-${Math.floor(Math.random() * 1000)}`
      });
    }
  }
  savePersistedShifts(allShifts);
}

export async function seedDefaultDataIfEmpty(): Promise<void> {
  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const count = await prisma.department.count();
      if (count === 0) {
        const stores = getPersistedStores();
        for (const s of stores) {
          await (prisma as any).store.upsert({
            where: { code: s.code },
            update: { name: s.name, brand: s.brand, city: s.city },
            create: { id: s.id, code: s.code, name: s.name, brand: s.brand, city: s.city }
          });
        }
        const depts = getPersistedDepartments();
        for (const d of depts) {
          await prisma.department.upsert({
            where: { id: d.id },
            update: { name: d.name, storeId: d.storeId || null },
            create: { id: d.id, name: d.name, storeId: d.storeId || null }
          });
        }
        const emps = getPersistedEmployees();
        for (const emp of emps) {
          const pref1 = emp.preferredWeekdayOff ?? 0;
          const pref2 = resolveSecondOffDay(pref1, emp.secondPreferredWeekdayOff);
          await (prisma.employee as any).upsert({
            where: { matricula: emp.matricula },
            update: {
              name: emp.name,
              role: emp.role || null,
              storeId: emp.storeId || null,
              departmentId: emp.departmentId,
              regime: '5x2',
              entryTime: emp.entryTime || '08:00',
              breakTime: emp.breakTime || '12:00 - 13:00',
              exitTime: emp.exitTime || '17:48',
              preferredWeekdayOff: pref1,
              secondPreferredWeekdayOff: pref2
            },
            create: {
              id: emp.id,
              matricula: emp.matricula,
              name: emp.name,
              role: emp.role || null,
              storeId: emp.storeId || null,
              departmentId: emp.departmentId,
              regime: '5x2',
              entryTime: emp.entryTime || '08:00',
              breakTime: emp.breakTime || '12:00 - 13:00',
              exitTime: emp.exitTime || '17:48',
              preferredWeekdayOff: pref1,
              secondPreferredWeekdayOff: pref2
            }
          });
        }
      }
    } catch (e) {
      console.warn('Falha no seed do Prisma:', e);
    }
  }
}

// --- GERENCIAMENTO DE FEEDBACKS DE COLABORADORES (COM ASSINATURAS DIGITAIS) ---

export async function getFeedbacks(storeId?: string, employeeId?: string): Promise<FeedbackEntry[]> {
  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      const rows = await (prisma as any).employeeFeedback.findMany({
        where: {
          ...(storeId ? { storeId } : {}),
          ...(employeeId ? { employeeId } : {})
        },
        orderBy: [{ feedbackDate: 'desc' }, { createdAt: 'desc' }]
      });
      if (Array.isArray(rows) && rows.length > 0) {
        const stores = getPersistedStores();
        return rows.map((r: any) => {
          const st = stores.find((s) => s.id === r.storeId);
          return {
            id: r.id,
            storeId: r.storeId,
            storeCode: st?.code ?? null,
            storeName: st?.name ?? null,
            employeeId: r.employeeId,
            employeeName: r.employeeName,
            employeeRole: r.employeeRole ?? null,
            employeeMatricula: r.employeeMatricula ?? null,
            departmentName: r.departmentName ?? null,
            feedbackDate: r.feedbackDate,
            responsibleName: r.responsibleName,
            description: r.description,
            additionalNotes: r.additionalNotes ?? null,
            employeeSignature: r.employeeSignature ?? null,
            managerSignature: r.managerSignature ?? null,
            finalized: Boolean(r.finalized),
            finalizedAt: r.finalizedAt ?? null,
            createdByEmail: r.createdByEmail,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            updatedByEmail: r.updatedByEmail ?? null
          };
        });
      }
    } catch (e) {
      console.warn('Erro ao consultar feedbacks via Prisma, usando armazenamento persistido:', e);
    }
  }

  let list = getPersistedFeedbacks();
  if (storeId) {
    list = list.filter((f) => f.storeId === storeId);
  }
  if (employeeId) {
    list = list.filter((f) => f.employeeId === employeeId);
  }
  return [...list].sort(
    (a, b) =>
      (b.feedbackDate || '').localeCompare(a.feedbackDate || '') ||
      (b.createdAt || '').localeCompare(a.createdAt || '')
  );
}

export async function createFeedback(input: {
  storeId: string;
  employeeId: string;
  employeeName: string;
  employeeRole?: string | null;
  employeeMatricula?: string | null;
  departmentName?: string | null;
  feedbackDate: string;
  responsibleName: string;
  description: string;
  additionalNotes?: string | null;
  employeeSignature?: string | null;
  managerSignature?: string | null;
  createdByEmail: string;
}): Promise<FeedbackEntry> {
  const nowIso = new Date().toISOString();
  const stores = getPersistedStores();
  const st = stores.find((s) => s.id === input.storeId);
  const empSig = input.employeeSignature && input.employeeSignature.startsWith('data:image/') ? input.employeeSignature : null;
  const mgrSig = input.managerSignature && input.managerSignature.startsWith('data:image/') ? input.managerSignature : null;
  const isFinalized = Boolean(empSig && mgrSig);

  const entry: FeedbackEntry = {
    id: `FB-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    storeId: input.storeId,
    storeCode: st?.code ?? null,
    storeName: st?.name ?? null,
    employeeId: input.employeeId,
    employeeName: input.employeeName.trim(),
    employeeRole: input.employeeRole?.trim() || null,
    employeeMatricula: input.employeeMatricula?.trim() || null,
    departmentName: input.departmentName?.trim() || null,
    feedbackDate: input.feedbackDate,
    responsibleName: input.responsibleName.trim(),
    description: input.description.trim(),
    additionalNotes: input.additionalNotes?.trim() || null,
    employeeSignature: empSig,
    managerSignature: mgrSig,
    finalized: isFinalized,
    finalizedAt: isFinalized ? nowIso : null,
    createdByEmail: input.createdByEmail,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedByEmail: input.createdByEmail
  };

  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      await (prisma as any).employeeFeedback.create({
        data: {
          id: entry.id,
          storeId: entry.storeId,
          employeeId: entry.employeeId,
          employeeName: entry.employeeName,
          employeeRole: entry.employeeRole,
          employeeMatricula: entry.employeeMatricula,
          departmentName: entry.departmentName,
          feedbackDate: entry.feedbackDate,
          responsibleName: entry.responsibleName,
          description: entry.description,
          additionalNotes: entry.additionalNotes,
          employeeSignature: entry.employeeSignature,
          managerSignature: entry.managerSignature,
          finalized: entry.finalized,
          finalizedAt: entry.finalizedAt,
          createdByEmail: entry.createdByEmail,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt,
          updatedByEmail: entry.updatedByEmail
        }
      });
    } catch (e) {
      console.warn('Erro ao salvar feedback no Prisma, salvando em arquivo permanente:', e);
    }
  }

  const all = getPersistedFeedbacks();
  all.unshift(entry);
  savePersistedFeedbacks(all);
  return entry;
}

export async function addFeedbackSignatures(
  id: string,
  data: {
    employeeSignature?: string | null;
    managerSignature?: string | null;
    updatedByEmail: string;
  },
  fallbackRecord?: FeedbackEntry
): Promise<{ feedback: FeedbackEntry | null; locked?: boolean }> {
  const all = getPersistedFeedbacks();
  const idx = all.findIndex((f) => f.id === id);
  const current = idx >= 0 ? all[idx] : fallbackRecord || null;

  if (!current) {
    return { feedback: null };
  }

  // Proteção: não permite alterar feedback já finalizado (assinado por ambas as partes)
  if (current.finalized || (current.employeeSignature && current.managerSignature)) {
    return { feedback: current, locked: true };
  }

  const nowIso = new Date().toISOString();
  const nextEmpSig =
    current.employeeSignature ||
    (data.employeeSignature && data.employeeSignature.startsWith('data:image/')
      ? data.employeeSignature
      : null);
  const nextMgrSig =
    current.managerSignature ||
    (data.managerSignature && data.managerSignature.startsWith('data:image/')
      ? data.managerSignature
      : null);
  const nextFinalized = Boolean(nextEmpSig && nextMgrSig);

  const updated: FeedbackEntry = {
    ...current,
    employeeSignature: nextEmpSig,
    managerSignature: nextMgrSig,
    finalized: nextFinalized,
    finalizedAt: nextFinalized ? nowIso : null,
    updatedAt: nowIso,
    updatedByEmail: data.updatedByEmail
  };

  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      await (prisma as any).employeeFeedback.upsert({
        where: { id: updated.id },
        update: {
          employeeSignature: updated.employeeSignature,
          managerSignature: updated.managerSignature,
          finalized: updated.finalized,
          finalizedAt: updated.finalizedAt,
          updatedAt: updated.updatedAt,
          updatedByEmail: updated.updatedByEmail
        },
        create: {
          id: updated.id,
          storeId: updated.storeId,
          employeeId: updated.employeeId,
          employeeName: updated.employeeName,
          employeeRole: updated.employeeRole,
          employeeMatricula: updated.employeeMatricula,
          departmentName: updated.departmentName,
          feedbackDate: updated.feedbackDate,
          responsibleName: updated.responsibleName,
          description: updated.description,
          additionalNotes: updated.additionalNotes,
          employeeSignature: updated.employeeSignature,
          managerSignature: updated.managerSignature,
          finalized: updated.finalized,
          finalizedAt: updated.finalizedAt,
          createdByEmail: updated.createdByEmail,
          createdAt: updated.createdAt,
          updatedAt: updated.updatedAt,
          updatedByEmail: updated.updatedByEmail
        }
      });
    } catch (e) {
      console.warn('Erro ao atualizar assinatura do feedback no Prisma:', e);
    }
  }

  if (idx >= 0) {
    all[idx] = updated;
  } else {
    all.unshift(updated);
  }
  savePersistedFeedbacks(all);
  return { feedback: updated };
}

export async function deleteFeedback(
  id: string
): Promise<{ deleted: boolean; removed?: FeedbackEntry }> {
  const prisma = getPrismaClient();
  if (prisma && (await isDbAvailable())) {
    try {
      await (prisma as any).employeeFeedback.delete({
        where: { id }
      });
    } catch (e) {
      console.warn('Erro ao deletar feedback no Prisma, removendo do arquivo persistido:', e);
    }
  }

  const all = getPersistedFeedbacks();
  const target = all.find((f) => f.id === id);
  const next = all.filter((f) => f.id !== id);
  if (next.length !== all.length) {
    savePersistedFeedbacks(next);
    return { deleted: true, removed: target };
  }
  return { deleted: false };
}
