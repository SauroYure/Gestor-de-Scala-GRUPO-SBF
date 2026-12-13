'use client';

const AUTH_TOKEN_STORAGE_KEY = 'sbf_auth_token_v1';

export function getStoredAuthToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null | undefined): void {
  if (typeof window === 'undefined') return;
  try {
    if (token) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignora restrição de storage em abas privadas
  }
}

export function clearStoredAuthToken(): void {
  setStoredAuthToken(null);
}

/**
 * Wrapper de fetch que envia automaticamente o token Bearer salvo no navegador
 * junto com o cookie HttpOnly (credentials: 'include') e cache: 'no-store'.
 */
export function authFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = getStoredAuthToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(input, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store'
  });
}
