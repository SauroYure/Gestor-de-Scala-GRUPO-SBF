import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported, Analytics } from 'firebase/analytics';

export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyBXs5NgCYeomj6U-Lmd-7j9q-CTNuAFTuE',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'scala-grupo-sbf.firebaseapp.com',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'scala-grupo-sbf',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'scala-grupo-sbf.firebasestorage.app',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '642035145835',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '1:642035145835:web:8260a8cf0f3698765a652e',
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || 'G-MDY0SXRHP1'
};

// Inicialização segura para Next.js (evita erro de app duplicado no hot reload / SSR)
export const firebaseApp: FirebaseApp =
  getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

let analyticsInstance: Analytics | null = null;

/**
 * Inicializa o Firebase Analytics exclusivamente no navegador (evita erro no SSR do Next.js)
 */
export async function initFirebaseAnalytics(): Promise<Analytics | null> {
  if (typeof window === 'undefined') return null;
  if (analyticsInstance) return analyticsInstance;
  try {
    const supported = await isSupported();
    if (!supported) return null;
    analyticsInstance = getAnalytics(firebaseApp);
    return analyticsInstance;
  } catch (err) {
    console.warn('Firebase Analytics indisponível neste ambiente:', err);
    return null;
  }
}
