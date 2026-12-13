import { NextRequest, NextResponse } from 'next/server';
import { attachSessionCookie, authenticateUser, createSessionToken } from '@/lib/auth';
import { ensureCloudHydrated } from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    await ensureCloudHydrated();
    const body = await request.json();
    const identifier = String(body.email || body.identifier || '').trim();
    const password = String(body.password || '');

    if (!identifier || !password) {
      return NextResponse.json(
        { error: 'Informe o e-mail (ou código da loja) e a senha.' },
        { status: 400 }
      );
    }

    const user = authenticateUser(identifier, password);
    if (!user) {
      return NextResponse.json(
        { error: 'Credenciais inválidas ou acesso desativado. Verifique o e-mail/código e a senha.' },
        { status: 401 }
      );
    }

    const token = createSessionToken(user);
    const response = NextResponse.json({
      success: true,
      user,
      token
    });
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');

    return attachSessionCookie(response, user);
  } catch (error) {
    console.error('Erro na rota POST /api/auth/login:', error);
    return NextResponse.json(
      { error: 'Erro ao realizar login.' },
      { status: 500 }
    );
  }
}
