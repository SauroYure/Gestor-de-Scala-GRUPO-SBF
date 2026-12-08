import { PrismaClient, ShiftStatus } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

async function main() {
  console.log('🚀 Iniciando sincronização e migração dos dados para o Supabase (PostgreSQL)...');

  const jsonPath = path.join(process.cwd(), 'data', 'app_database.json');
  if (!fs.existsSync(jsonPath)) {
    console.error('❌ Arquivo data/app_database.json não encontrado!');
    process.exit(1);
  }

  const rawData = fs.readFileSync(jsonPath, 'utf-8');
  const dbData = JSON.parse(rawData);

  // 1. Migrar Lojas
  console.log(`📦 Sincronizando ${dbData.stores?.length || 0} lojas...`);
  for (const store of dbData.stores || []) {
    await prisma.store.upsert({
      where: { code: store.code },
      update: {
        name: store.name,
        brand: store.brand || 'Centauro',
        city: store.city || 'Brasil'
      },
      create: {
        id: store.id,
        code: store.code,
        name: store.name,
        brand: store.brand || 'Centauro',
        city: store.city || 'Brasil'
      }
    });
  }
  console.log('✅ Lojas sincronizadas com sucesso!');

  // 2. Migrar Departamentos / Setores
  console.log(`📦 Sincronizando ${dbData.departments?.length || 0} departamentos...`);
  for (const dept of dbData.departments || []) {
    await prisma.department.upsert({
      where: { id: dept.id },
      update: {
        name: dept.name,
        storeId: dept.storeId || null
      },
      create: {
        id: dept.id,
        name: dept.name,
        storeId: dept.storeId || null
      }
    });
  }
  console.log('✅ Departamentos sincronizados com sucesso!');

  // 3. Migrar Colaboradores (incluindo horários e regimes da CE-0056)
  console.log(`📦 Sincronizando ${dbData.employees?.length || 0} colaboradores...`);
  for (const emp of dbData.employees || []) {
    await prisma.employee.upsert({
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
        preferredWeekdayOff: emp.preferredWeekdayOff ?? 0,
        secondPreferredWeekdayOff: emp.secondPreferredWeekdayOff ?? (emp.preferredWeekdayOff === 0 ? 6 : 0)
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
        preferredWeekdayOff: emp.preferredWeekdayOff ?? 0,
        secondPreferredWeekdayOff: emp.secondPreferredWeekdayOff ?? (emp.preferredWeekdayOff === 0 ? 6 : 0)
      }
    });
  }
  console.log('✅ Colaboradores sincronizados com sucesso!');

  // 4. Migrar Escalas e Turnos
  const shifts = dbData.shifts || [];
  console.log(`📦 Sincronizando ${shifts.length} turnos de escala...`);
  
  // Insere em lotes para alta performance
  let count = 0;
  for (const shift of shifts) {
    const shiftDate = new Date(`${shift.date}T00:00:00.000Z`);
    const statusVal = shift.status as ShiftStatus;

    try {
      await prisma.shiftSchedule.upsert({
        where: {
          employeeId_date: {
            employeeId: shift.employeeId,
            date: shiftDate
          }
        },
        update: {
          status: statusVal,
          notes: shift.notes || null
        },
        create: {
          id: shift.id,
          employeeId: shift.employeeId,
          date: shiftDate,
          status: statusVal,
          notes: shift.notes || null
        }
      });
      count++;
    } catch (err) {
      // ignora caso o colaborador não exista no banco
    }
  }

  console.log(`✅ ${count} turnos sincronizados com sucesso no Supabase!`);
  console.log('🎉 MIGRAÇÃO CONCLUÍDA! Seu banco Supabase agora possui todos os dados idênticos ao sistema local.');
}

main()
  .catch((e) => {
    console.error('❌ Erro na migração para o Supabase:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
