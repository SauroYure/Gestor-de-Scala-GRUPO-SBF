import { NextRequest, NextResponse } from 'next/server';
import { getEmployees, createEmployee, deleteEmployee, updateEmployee } from '@/lib/dbService';
import { requireSession, resolveAuthorizedStoreId } from '@/lib/auth';
import { ensureCloudHydrated, syncCloudAfterWrite } from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  await ensureCloudHydrated();
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const storeId = resolveAuthorizedStoreId(auth.user, searchParams.get('storeId'));
    const departmentId = searchParams.get('departmentId') || undefined;
    const employees = await getEmployees(storeId, departmentId);
    return NextResponse.json({ employees });
  } catch (error) {
    console.error('Erro na rota GET /api/employees:', error);
    return NextResponse.json({ error: 'Erro ao buscar colaboradores' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  await ensureCloudHydrated({ force: true });
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const {
      name,
      matricula,
      role,
      storeId,
      departmentId,
      entryTime,
      breakTime,
      exitTime,
      preferredWeekdayOff,
      secondPreferredWeekdayOff
    } = body;

    if (!name || !matricula) {
      return NextResponse.json(
        { error: 'Nome e matrícula são obrigatórios.' },
        { status: 400 }
      );
    }

    const authorizedStoreId = resolveAuthorizedStoreId(auth.user, storeId ? String(storeId) : undefined);
    const pref1 = preferredWeekdayOff !== undefined && preferredWeekdayOff !== null ? parseInt(String(preferredWeekdayOff), 10) : 0;
    const rawPref2 =
      secondPreferredWeekdayOff !== undefined && secondPreferredWeekdayOff !== null && secondPreferredWeekdayOff !== ''
        ? parseInt(String(secondPreferredWeekdayOff), 10)
        : null;
    const pref2 =
      rawPref2 !== null && !Number.isNaN(rawPref2) && rawPref2 >= 0 && rawPref2 <= 6 && rawPref2 !== pref1
        ? rawPref2
        : null;

    const employee = await createEmployee({
      name: String(name).trim(),
      matricula: String(matricula).trim().toUpperCase(),
      role: role ? String(role).trim() : null,
      storeId: authorizedStoreId,
      departmentId: departmentId ? String(departmentId) : undefined,
      regime: '5x2',
      entryTime: entryTime ? String(entryTime).trim() : undefined,
      breakTime: breakTime ? String(breakTime).trim() : undefined,
      exitTime: exitTime ? String(exitTime).trim() : undefined,
      preferredWeekdayOff: pref1,
      secondPreferredWeekdayOff: pref2
    });

    await syncCloudAfterWrite({ syncCore: true });

    return NextResponse.json({ success: true, employee });
  } catch (error) {
    console.error('Erro na rota POST /api/employees:', error);
    return NextResponse.json({ error: 'Erro ao criar colaborador' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  await ensureCloudHydrated({ force: true });
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'ID do colaborador é obrigatório.' }, { status: 400 });
    }

    if (auth.user.role !== 'SUPER_ADMIN') {
      const storeEmployees = await getEmployees(auth.user.storeId || undefined);
      const belongsToStore = storeEmployees.some((e) => e.id === id);
      if (!belongsToStore) {
        return NextResponse.json(
          { error: 'Você só pode remover colaboradores da sua própria loja.' },
          { status: 403 }
        );
      }
    }

    const success = await deleteEmployee(id);
    if (success) {
      await syncCloudAfterWrite({ syncCore: true });
    }
    return NextResponse.json({ success });
  } catch (error) {
    console.error('Erro na rota DELETE /api/employees:', error);
    return NextResponse.json({ error: 'Erro ao remover colaborador' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  await ensureCloudHydrated({ force: true });
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const {
      id,
      name,
      matricula,
      role,
      storeId,
      departmentId,
      entryTime,
      breakTime,
      exitTime,
      preferredWeekdayOff,
      secondPreferredWeekdayOff
    } = body;

    if (!id) {
      return NextResponse.json(
        { error: 'ID do colaborador é obrigatório para atualização.' },
        { status: 400 }
      );
    }

    if (auth.user.role !== 'SUPER_ADMIN') {
      const storeEmployees = await getEmployees(auth.user.storeId || undefined);
      const belongsToStore = storeEmployees.some((e) => e.id === String(id));
      if (!belongsToStore) {
        return NextResponse.json(
          { error: 'Você só pode editar colaboradores da sua própria loja.' },
          { status: 403 }
        );
      }
    }

    const authorizedStoreId =
      auth.user.role === 'SUPER_ADMIN'
        ? storeId !== undefined
          ? String(storeId)
          : undefined
        : auth.user.storeId || undefined;

    const updated = await updateEmployee(String(id), {
      name: name !== undefined ? String(name).trim() : undefined,
      matricula: matricula !== undefined ? String(matricula).trim().toUpperCase() : undefined,
      role: role !== undefined ? (role ? String(role).trim() : null) : undefined,
      storeId: authorizedStoreId,
      departmentId: departmentId !== undefined ? String(departmentId) : undefined,
      regime: '5x2',
      entryTime: entryTime !== undefined ? String(entryTime).trim() : undefined,
      breakTime: breakTime !== undefined ? String(breakTime).trim() : undefined,
      exitTime: exitTime !== undefined ? String(exitTime).trim() : undefined,
      preferredWeekdayOff:
        preferredWeekdayOff !== undefined && preferredWeekdayOff !== null
          ? parseInt(String(preferredWeekdayOff), 10)
          : undefined,
      secondPreferredWeekdayOff:
        secondPreferredWeekdayOff === null || secondPreferredWeekdayOff === ''
          ? null
          : secondPreferredWeekdayOff !== undefined
          ? parseInt(String(secondPreferredWeekdayOff), 10)
          : undefined
    });

    if (!updated) {
      return NextResponse.json(
        { error: 'Colaborador não encontrado.' },
        { status: 404 }
      );
    }

    await syncCloudAfterWrite({ syncCore: true });

    return NextResponse.json({ success: true, employee: updated });
  } catch (error) {
    console.error('Erro na rota PUT /api/employees:', error);
    return NextResponse.json({ error: 'Erro ao atualizar colaborador' }, { status: 500 });
  }
}
