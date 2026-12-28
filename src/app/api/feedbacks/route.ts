import { NextRequest, NextResponse } from 'next/server';
import { getEmployees, getFeedbacks, createFeedback, addFeedbackSignatures, deleteFeedback } from '@/lib/dbService';
import { requireSession, resolveAuthorizedStoreId } from '@/lib/auth';
import {
  ensureCloudHydrated,
  syncCloudAfterWrite,
  getCloudSyncStatus,
  appendAuditLog,
  isCloudSyncEnabled
} from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/feedbacks
 * Lista todos os feedbacks da loja autorizada (ou filtrados por colaborador).
 */
export async function GET(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    await ensureCloudHydrated({ loadFeedbacks: true });
    const { searchParams } = new URL(request.url);
    const storeId = resolveAuthorizedStoreId(auth.user, searchParams.get('storeId'));
    const employeeId = searchParams.get('employeeId') || undefined;

    const feedbacks = await getFeedbacks(storeId, employeeId);
    const res = NextResponse.json({
      feedbacks,
      cloudPersistent: getCloudSyncStatus().available
    });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (error) {
    console.error('Erro na rota GET /api/feedbacks:', error);
    return NextResponse.json(
      { error: 'Erro ao consultar histórico de feedbacks.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/feedbacks
 * Registra um novo feedback vinculado a um colaborador existente e suas assinaturas digitais.
 */
export async function POST(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    await ensureCloudHydrated({ force: true, loadFeedbacks: true, loadAudit: true });
    const body = await request.json();
    const {
      storeId,
      employeeId,
      employeeName,
      employeeRole,
      employeeMatricula,
      departmentName,
      feedbackDate,
      responsibleName,
      description,
      additionalNotes,
      employeeSignature,
      managerSignature
    } = body;

    if (!employeeId || !employeeName || !responsibleName || !description) {
      return NextResponse.json(
        { error: 'Colaborador, responsável e descrição do feedback são obrigatórios.' },
        { status: 400 }
      );
    }

    const cleanDate =
      typeof feedbackDate === 'string' && ISO_DATE_RE.test(feedbackDate)
        ? feedbackDate
        : new Date().toISOString().slice(0, 10);

    const authorizedStoreId = resolveAuthorizedStoreId(
      auth.user,
      storeId ? String(storeId) : undefined
    );

    if (!authorizedStoreId) {
      return NextResponse.json(
        { error: 'Selecione uma loja válida para registrar o feedback.' },
        { status: 400 }
      );
    }

    // Garantir isolamento de loja para usuários de filial
    const allEmps = await getEmployees();
    const matchedEmp = allEmps.find((e) => e.id === String(employeeId));
    if (
      auth.user.role !== 'SUPER_ADMIN' &&
      matchedEmp &&
      matchedEmp.storeId &&
      matchedEmp.storeId !== authorizedStoreId
    ) {
      return NextResponse.json(
        { error: 'Você só pode registrar feedbacks para colaboradores da sua própria loja.' },
        { status: 403 }
      );
    }

    const feedback = await createFeedback({
      storeId: authorizedStoreId,
      employeeId: String(employeeId),
      employeeName: matchedEmp?.name || String(employeeName).trim(),
      employeeRole: matchedEmp?.role ?? (employeeRole ? String(employeeRole).trim() : null),
      employeeMatricula: matchedEmp?.matricula ?? (employeeMatricula ? String(employeeMatricula).trim() : null),
      departmentName: matchedEmp?.departmentName ?? (departmentName ? String(departmentName).trim() : null),
      feedbackDate: cleanDate,
      responsibleName: String(responsibleName).trim(),
      description: String(description).trim(),
      additionalNotes: additionalNotes ? String(additionalNotes).trim() : null,
      employeeSignature: typeof employeeSignature === 'string' ? employeeSignature : null,
      managerSignature: typeof managerSignature === 'string' ? managerSignature : null,
      createdByEmail: auth.user.email
    });

    const sigSummary =
      feedback.employeeSignature && feedback.managerSignature
        ? 'Assinado por ambos (Finalizado)'
        : feedback.employeeSignature
          ? 'Assinado apenas pelo colaborador'
          : feedback.managerSignature
            ? 'Assinado apenas pelo responsável'
            : 'Sem assinaturas';

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: authorizedStoreId,
      action: 'FEEDBACK_CREATE',
      entityName: feedback.employeeName,
      summary: `Registrou feedback para "${feedback.employeeName}" em ${feedback.feedbackDate} (Resp.: ${feedback.responsibleName}) • ${sigSummary}`,
      details: {
        feedbackId: feedback.id,
        feedbackDate: feedback.feedbackDate,
        finalized: feedback.finalized
      }
    });

    const cloudSaved = await syncCloudAfterWrite({
      syncCore: false,
      syncAudit: true,
      syncFeedbacks: true
    });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar o salvamento do feedback no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      feedback,
      cloudSaved,
      auditLog
    });
  } catch (error) {
    console.error('Erro na rota POST /api/feedbacks:', error);
    return NextResponse.json(
      { error: 'Erro ao salvar registro de feedback.' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/feedbacks
 * Permite APENAS complementar assinaturas pendentes em feedbacks ainda não finalizados.
 * Feedbacks já finalizados (assinados por ambas as partes) são bloqueados contra qualquer alteração.
 */
export async function PUT(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    await ensureCloudHydrated({ force: true, loadFeedbacks: true, loadAudit: true });
    const body = await request.json();
    const { id, employeeSignature, managerSignature, fallbackFeedback } = body;

    if (!id) {
      return NextResponse.json({ error: 'ID do feedback é obrigatório.' }, { status: 400 });
    }

    const existingList = await getFeedbacks();
    const existing = existingList.find((f) => f.id === String(id)) || fallbackFeedback;

    if (!existing) {
      return NextResponse.json({ error: 'Registro de feedback não encontrado.' }, { status: 404 });
    }

    if (auth.user.role !== 'SUPER_ADMIN' && existing.storeId !== auth.user.storeId) {
      return NextResponse.json(
        { error: 'Você só pode gerenciar feedbacks da sua própria loja.' },
        { status: 403 }
      );
    }

    const result = await addFeedbackSignatures(
      String(id),
      {
        employeeSignature: typeof employeeSignature === 'string' ? employeeSignature : null,
        managerSignature: typeof managerSignature === 'string' ? managerSignature : null,
        updatedByEmail: auth.user.email
      },
      fallbackFeedback
    );

    if (result.locked) {
      return NextResponse.json(
        { error: 'Este feedback já foi finalizado e assinado por ambas as partes. Alterações não são permitidas.' },
        { status: 403 }
      );
    }

    if (!result.feedback) {
      return NextResponse.json({ error: 'Feedback não encontrado.' }, { status: 404 });
    }

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: result.feedback.storeId,
      action: 'FEEDBACK_UPDATE',
      entityName: result.feedback.employeeName,
      summary: `Complementou assinatura no feedback ${result.feedback.id} de "${result.feedback.employeeName}"${result.feedback.finalized ? ' (Finalizado e bloqueado)' : ''}`,
      details: {
        feedbackId: result.feedback.id,
        finalized: result.feedback.finalized
      }
    });

    const cloudSaved = await syncCloudAfterWrite({
      syncCore: false,
      syncAudit: true,
      syncFeedbacks: true
    });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar o salvamento do feedback no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      feedback: result.feedback,
      cloudSaved,
      auditLog
    });
  } catch (error) {
    console.error('Erro na rota PUT /api/feedbacks:', error);
    return NextResponse.json(
      { error: 'Erro ao atualizar assinaturas do feedback.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/feedbacks?id=...
 * Remove um registro de feedback respeitando o isolamento por loja e gravando log de auditoria.
 */
export async function DELETE(request: NextRequest) {
  const auth = requireSession(request);
  if (auth.response) return auth.response;

  try {
    await ensureCloudHydrated({ force: true, loadFeedbacks: true, loadAudit: true });
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const storeIdParam = searchParams.get('storeId') || undefined;
    const empNameParam = searchParams.get('employeeName') || undefined;

    if (!id) {
      return NextResponse.json({ error: 'ID do feedback é obrigatório.' }, { status: 400 });
    }

    const existingList = await getFeedbacks();
    const existing = existingList.find((f) => f.id === id);

    if (
      auth.user.role !== 'SUPER_ADMIN' &&
      existing &&
      existing.storeId &&
      existing.storeId !== auth.user.storeId
    ) {
      return NextResponse.json(
        { error: 'Você só pode apagar feedbacks da sua própria loja.' },
        { status: 403 }
      );
    }

    const { deleted, removed } = await deleteFeedback(id);
    const targetStoreId =
      removed?.storeId ||
      resolveAuthorizedStoreId(auth.user, storeIdParam) ||
      null;
    const targetName = removed?.employeeName || empNameParam || id;

    const auditLog = appendAuditLog({
      actorEmail: auth.user.email,
      actorName: auth.user.name,
      actorRole: auth.user.role,
      storeId: targetStoreId,
      action: 'FEEDBACK_DELETE',
      entityName: targetName,
      summary: `Apagou registro de feedback (${id}) de "${targetName}"${removed?.feedbackDate ? ` (data ${removed.feedbackDate})` : ''}`,
      details: { feedbackId: id, deletedOnServer: deleted }
    });

    const cloudSaved = await syncCloudAfterWrite({
      syncCore: false,
      syncAudit: true,
      syncFeedbacks: true
    });
    if (isCloudSyncEnabled() && !cloudSaved) {
      return NextResponse.json(
        { error: 'Não foi possível confirmar o salvamento do feedback no banco de dados. Tente novamente.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      id,
      deleted,
      cloudSaved,
      auditLog
    });
  } catch (error) {
    console.error('Erro na rota DELETE /api/feedbacks:', error);
    return NextResponse.json(
      { error: 'Erro ao apagar feedback.' },
      { status: 500 }
    );
  }
}
