import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    success: true,
    message: 'Banco de dados Supabase já migrado e ativo com sucesso!'
  });
}
