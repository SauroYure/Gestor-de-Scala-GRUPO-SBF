import { NextRequest, NextResponse } from 'next/server';
import { getSessionFromRequest } from '@/lib/auth';
import { ensureCloudHydrated } from '@/lib/fileStorage';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  await ensureCloudHydrated();
  const user = getSessionFromRequest(request);
  const res = !user
    ? NextResponse.json({ authenticated: false, user: null })
    : NextResponse.json({ authenticated: true, user });

  res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  return res;
}
