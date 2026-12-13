import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { AuthUser, StoreInfo, StoredUser } from './types';
import {
  getOrCreateAuthSecret,
  getPersistedStores,
  getPersistedUsers,
  savePersistedUsers
} from './fileStorage';

export const SESSION_COOKIE_NAME = 'sbf_session';
export const SUPER_ADMIN_EMAIL = 'sauro@gruposbf.com.br';
export const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Saurosbf2026';
export const DEFAULT_STORE_PASSWORD = process.env.STORE_DEFAULT_PASSWORD || 'sbf@2026';

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 dias

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function sanitizeUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    storeId: user.storeId,
    storeCode: user.storeCode ?? null,
    storeName: user.storeName ?? null,
    active: user.active
  };
}

export function buildDefaultStoreEmail(storeCode: string): string {
  const slug = storeCode
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '');
  return `${slug || 'loja'}@gruposbf.com.br`;
}

/**
 * Garante que exista exatamente o acesso Master (Sauro@gruposbf.com.br)
 * e um acesso individual para cada loja cadastrada.
 */
export function ensureDefaultUsers(): StoredUser[] {
  const users = [...getPersistedUsers()];
  const stores = getPersistedStores();
  let changed = false;

  // 1. Garantir conta exclusiva do Programador (SUPER_ADMIN)
  const adminIdx = users.findIndex((u) => u.email.toLowerCase() === SUPER_ADMIN_EMAIL);
  if (adminIdx === -1) {
    users.unshift({
      id: 'user-super-admin-sauro',
      email: 'Sauro@gruposbf.com.br',
      name: 'Sauro (Programador)',
      role: 'SUPER_ADMIN',
      storeId: null,
      storeCode: null,
      storeName: 'Todas as Lojas (Master)',
      active: true,
      passwordHash: hashPassword(DEFAULT_ADMIN_PASSWORD),
      createdAt: new Date().toISOString()
    });
    changed = true;
  } else {
    // Blindagem: garante que o email master sempre tenha role SUPER_ADMIN e ativo
    if (users[adminIdx].role !== 'SUPER_ADMIN' || !users[adminIdx].active || users[adminIdx].storeId !== null) {
      users[adminIdx] = {
        ...users[adminIdx],
        role: 'SUPER_ADMIN',
        storeId: null,
        active: true
      };
      changed = true;
    }
  }

  // Blindagem extra: nenhum outro email pode ter role SUPER_ADMIN
  for (let i = 0; i < users.length; i++) {
    if (users[i].email.toLowerCase() !== SUPER_ADMIN_EMAIL && users[i].role === 'SUPER_ADMIN') {
      users[i] = { ...users[i], role: 'STORE_USER' };
      changed = true;
    }
  }

  // 2. Garantir 1 conta vinculada para cada loja existente
  for (const store of stores) {
    const existingStoreUser = users.find((u) => u.role === 'STORE_USER' && u.storeId === store.id);
    if (!existingStoreUser) {
      const candidateEmail = buildDefaultStoreEmail(store.code);
      const emailTaken = users.some((u) => u.email.toLowerCase() === candidateEmail.toLowerCase());
      const finalEmail = emailTaken ? `${store.id}@gruposbf.com.br` : candidateEmail;

      users.push({
        id: `user-store-${store.id}`,
        email: finalEmail,
        name: `Acesso ${store.code}`,
        role: 'STORE_USER',
        storeId: store.id,
        storeCode: store.code,
        storeName: store.name,
        active: true,
        passwordHash: hashPassword(DEFAULT_STORE_PASSWORD),
        createdAt: new Date().toISOString()
      });
      changed = true;
    } else if (existingStoreUser.storeCode !== store.code || existingStoreUser.storeName !== store.name) {
      existingStoreUser.storeCode = store.code;
      existingStoreUser.storeName = store.name;
      changed = true;
    }
  }

  if (changed) {
    savePersistedUsers(users);
  }

  return users;
}

/**
 * Cria o acesso automático ao cadastrar uma nova filial.
 */
export function ensureStoreUserAccount(store: StoreInfo, customEmail?: string, customPassword?: string): AuthUser {
  const users = ensureDefaultUsers();
  const existing = users.find((u) => u.role === 'STORE_USER' && u.storeId === store.id);
  if (existing) {
    if (customEmail && customEmail.trim().toLowerCase() !== SUPER_ADMIN_EMAIL) {
      existing.email = customEmail.trim();
    }
    if (customPassword && customPassword.trim().length >= 4) {
      existing.passwordHash = hashPassword(customPassword.trim());
    }
    existing.storeCode = store.code;
    existing.storeName = store.name;
    savePersistedUsers(users);
    return sanitizeUser(existing);
  }

  const email = (customEmail?.trim() || buildDefaultStoreEmail(store.code)).toLowerCase();
  const finalEmail = email === SUPER_ADMIN_EMAIL ? `${store.id}@gruposbf.com.br` : email;
  const newUser: StoredUser = {
    id: `user-store-${store.id}`,
    email: finalEmail,
    name: `Acesso ${store.code}`,
    role: 'STORE_USER',
    storeId: store.id,
    storeCode: store.code,
    storeName: store.name,
    active: true,
    passwordHash: hashPassword(customPassword?.trim() || DEFAULT_STORE_PASSWORD),
    createdAt: new Date().toISOString()
  };

  users.push(newUser);
  savePersistedUsers(users);
  return sanitizeUser(newUser);
}

/**
 * Autentica por e-mail (ex.: Sauro@gruposbf.com.br ou ce-0056@gruposbf.com.br)
 * ou código da loja (ex.: CE-0056) + senha.
 */
export function authenticateUser(identifier: string, password: string): AuthUser | null {
  const normalized = identifier.trim().toLowerCase();
  const cleanPassword = password.trim();
  if (!normalized || !cleanPassword) return null;

  const normalizedSlug = normalized.replace(/[^a-z0-9]/g, '');
  const users = ensureDefaultUsers();
  const found = users.find((u) => {
    if (u.email.toLowerCase() === normalized) return true;
    if (u.role === 'STORE_USER' && u.storeCode) {
      const codeLower = u.storeCode.toLowerCase();
      const codeSlug = codeLower.replace(/[^a-z0-9]/g, '');
      if (codeLower === normalized || codeSlug === normalizedSlug) return true;
    }
    return false;
  });

  if (!found || !found.active) return null;

  const firstUpper = cleanPassword.charAt(0).toUpperCase() + cleanPassword.slice(1);
  const firstLower = cleanPassword.charAt(0).toLowerCase() + cleanPassword.slice(1);
  const passwordMatches =
    verifyPassword(cleanPassword, found.passwordHash) ||
    (firstUpper !== cleanPassword && verifyPassword(firstUpper, found.passwordHash)) ||
    (firstLower !== cleanPassword && verifyPassword(firstLower, found.passwordHash));

  if (!passwordMatches) return null;

  return sanitizeUser(found);
}

interface SessionPayload {
  uid: string;
  email: string;
  name?: string;
  role: 'SUPER_ADMIN' | 'STORE_USER';
  storeId: string | null;
  storeCode?: string | null;
  storeName?: string | null;
  exp: number;
}

export function createSessionToken(user: AuthUser): string {
  const secret = getOrCreateAuthSecret();
  const payload: SessionPayload = {
    uid: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    storeId: user.storeId,
    storeCode: user.storeCode ?? null,
    storeName: user.storeName ?? null,
    exp: Date.now() + SESSION_MAX_AGE_SECONDS * 1000
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string | undefined): AuthUser | null {
  if (!token || !token.includes('.')) return null;
  const [encodedPayload, signature] = token.split('.');
  if (!encodedPayload || !signature) return null;

  try {
    const secret = getOrCreateAuthSecret();
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(encodedPayload)
      .digest('base64url');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const payload: SessionPayload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    );

    if (!payload.exp || payload.exp < Date.now()) {
      return null;
    }

    // Blindagem: somente Sauro@gruposbf.com.br pode operar como SUPER_ADMIN
    if (payload.role === 'SUPER_ADMIN' && payload.email.toLowerCase() !== SUPER_ADMIN_EMAIL) {
      return null;
    }

    const users = ensureDefaultUsers();
    const freshUser = users.find(
      (u) => u.id === payload.uid || u.email.toLowerCase() === payload.email.toLowerCase()
    );

    if (freshUser) {
      if (!freshUser.active) return null;
      if (freshUser.role === 'SUPER_ADMIN' && freshUser.email.toLowerCase() !== SUPER_ADMIN_EMAIL) {
        return null;
      }
      return sanitizeUser(freshUser);
    }

    // Fallback stateless seguro para contas recém-criadas em ambientes serverless (Vercel)
    return {
      id: payload.uid,
      email: payload.email,
      name: payload.name || payload.email,
      role: payload.email.toLowerCase() === SUPER_ADMIN_EMAIL ? 'SUPER_ADMIN' : 'STORE_USER',
      storeId: payload.storeId ?? null,
      storeCode: payload.storeCode ?? null,
      storeName: payload.storeName ?? null,
      active: true
    };
  } catch {
    return null;
  }
}

export function getSessionFromRequest(request: NextRequest): AuthUser | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    const bearerUser = verifySessionToken(bearerToken);
    if (bearerUser) return bearerUser;
  }

  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(cookieToken);
}

export function attachSessionCookie(response: NextResponse, user: AuthUser): NextResponse {
  const token = createSessionToken(user);
  const isSecureEnv = Boolean(process.env.VERCEL);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureEnv,
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS
  });
  return response;
}

export function clearSessionCookie(response: NextResponse): NextResponse {
  const isSecureEnv = Boolean(process.env.VERCEL);
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureEnv,
    path: '/',
    maxAge: 0
  });
  return response;
}

export function requireSession(
  request: NextRequest
): { user: AuthUser; response?: undefined } | { user?: undefined; response: NextResponse } {
  const user = getSessionFromRequest(request);
  if (!user) {
    return {
      response: NextResponse.json(
        { error: 'Sessão expirada ou não autenticada. Faça login para continuar.' },
        { status: 401 }
      )
    };
  }
  return { user };
}

export function requireSuperAdmin(
  request: NextRequest
): { user: AuthUser; response?: undefined } | { user?: undefined; response: NextResponse } {
  const auth = requireSession(request);
  if (auth.response) return auth;

  if (
    auth.user.role !== 'SUPER_ADMIN' ||
    auth.user.email.toLowerCase() !== SUPER_ADMIN_EMAIL
  ) {
    return {
      response: NextResponse.json(
        { error: 'Acesso restrito ao Programador (Sauro@gruposbf.com.br).' },
        { status: 403 }
      )
    };
  }

  return { user: auth.user };
}

/**
 * Resolve o storeId autorizado na requisição:
 * - SUPER_ADMIN (Sauro@gruposbf.com.br): pode consultar/alterar qualquer loja
 * - STORE_USER (Loja): sempre restrito estritamente ao próprio storeId
 */
export function resolveAuthorizedStoreId(user: AuthUser, requestedStoreId?: string | null): string | undefined {
  if (user.role === 'SUPER_ADMIN') {
    return requestedStoreId || undefined;
  }
  return user.storeId || undefined;
}
