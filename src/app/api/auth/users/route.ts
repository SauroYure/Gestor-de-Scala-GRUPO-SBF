import { NextRequest, NextResponse } from 'next/server';
import {
  ensureDefaultUsers,
  hashPassword,
  requireSuperAdmin,
  sanitizeUser,
  SUPER_ADMIN_EMAIL
} from '@/lib/auth';
import { savePersistedUsers, ensureCloudHydrated, syncCloudAfterWrite, appendAuditLog } from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

/**
 * Lista todos os acessos (exclusivo do Programador: Sauro@gruposbf.com.br)
 */
export async function GET(request: NextRequest) {
  await ensureCloudHydrated();
  const auth = requireSuperAdmin(request);
  if (auth.response) return auth.response;

  const users = ensureDefaultUsers().map(sanitizeUser);
  return NextResponse.json({ users });
}

/**
 * Atualiza e-mail, senha ou status ativo de uma loja ou altera a senha do Programador.
 * Nunca permite promover outro e-mail para SUPER_ADMIN.
 */
export async function PUT(request: NextRequest) {
  await ensureCloudHydrated({ force: true, loadAudit: true });
  const auth = requireSuperAdmin(request);
  if (auth.response) return auth.response;

  try {
    const body = await request.json();
    const { id, email, name, newPassword, active } = body;

    if (!id) {
      return NextResponse.json({ error: 'ID do acesso é obrigatório.' }, { status: 400 });
    }

    const users = ensureDefaultUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) {
      return NextResponse.json({ error: 'Acesso não encontrado.' }, { status: 404 });
    }

    const target = users[idx];
    const isMasterAccount = target.email.toLowerCase() === SUPER_ADMIN_EMAIL;

    // E-mail do Programador é fixo (Sauro@gruposbf.com.br) e não pode ser desativado
    if (!isMasterAccount && email !== undefined) {
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return NextResponse.json({ error: 'Informe um e-mail válido.' }, { status: 400 });
      }
      if (cleanEmail === SUPER_ADMIN_EMAIL) {
        return NextResponse.json(
          { error: 'O e-mail master pertence exclusivamente ao Programador.' },
          { status: 400 }
        );
      }
      const duplicate = users.some(
        (u) => u.id !== target.id && u.email.toLowerCase() === cleanEmail
      );
      if (duplicate) {
        return NextResponse.json(
          { error: 'Este e-mail já está em uso por outra loja.' },
          { status: 400 }
        );
      }
      target.email = cleanEmail;
    }

    if (name !== undefined && String(name).trim()) {
      target.name = String(name).trim();
    }

    if (newPassword !== undefined && String(newPassword).trim() !== '') {
      const cleanPass = String(newPassword).trim();
      if (cleanPass.length < 4) {
        return NextResponse.json(
          { error: 'A senha deve ter pelo menos 4 caracteres.' },
          { status: 400 }
        );
      }
      target.passwordHash = hashPassword(cleanPass);
    }

    if (!isMasterAccount && active !== undefined) {
      target.active = Boolean(active);
    }

    users[idx] = target;
    savePersistedUsers(users);
    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: target.storeId || null,
      storeCode: target.storeCode || null,
      storeName: target.storeName || null,
      action: 'USER_UPDATE',
      entityName: target.email,
      summary: `Atualizou credenciais de acesso de "${target.email}" (${target.active ? 'Ativo' : 'Desativado'})${newPassword ? ' • Senha alterada' : ''}`
    });
    await syncCloudAfterWrite({ syncCore: true, syncAudit: true });

    return NextResponse.json({
      success: true,
      user: sanitizeUser(target),
      auditLog
    });
  } catch (error) {
    console.error('Erro na rota PUT /api/auth/users:', error);
    return NextResponse.json(
      { error: 'Erro ao atualizar acesso.' },
      { status: 500 }
    );
  }
}
