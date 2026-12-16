import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  collection,
  doc,
  Firestore,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { DEFAULT_TEAM_ID, sanitizeId } from '../utils/dateAndShift';

export const LOCAL_DEMO_STORAGE_KEY = 'turnospro_local_demo_v1';

export const activeFirebaseConfig = firebaseConfig;
export const firebaseApp = initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const db: Firestore = firebaseConfig.firestoreDatabaseId
  ? getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId)
  : getFirestore(firebaseApp);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function formatAuthErr(err: unknown): string {
  const e = err as { code?: string; message?: string } | null;
  const code = e?.code || '';
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    return 'Para iniciar sesión con Google necesitas abrir la app desde una dirección web https://.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `Este dominio (${window.location.hostname}) no está autorizado en Firebase. Prueba el modo local sin cuenta o abre la URL publicada de la app.`;
  }
  if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
    return 'El navegador bloqueó la ventana emergente de Google. Permite las ventanas emergentes o abre la app en una pestaña nueva.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Se cerró la ventana de inicio de sesión antes de completar el acceso con Google. Inténtalo de nuevo o abre la app en una pestaña nueva.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Error de red al conectar con Google. Revisa tu conexión e inténtalo de nuevo.';
  }
  return e?.message || 'No se pudo iniciar sesión.';
}

export function teamSubColPath(uid: string, teamId: string, sub: string): string {
  if (!teamId || teamId === DEFAULT_TEAM_ID) return `users/${uid}/${sub}`;
  return `users/${uid}/teams/${sanitizeId(teamId)}/${sub}`;
}

export function teamSubCol(uid: string, teamId: string, sub: string) {
  if (!teamId || teamId === DEFAULT_TEAM_ID) return collection(db, 'users', uid, sub);
  return collection(db, 'users', uid, 'teams', sanitizeId(teamId), sub);
}

export function teamSubDoc(uid: string, teamId: string, sub: string, docId: string) {
  if (!teamId || teamId === DEFAULT_TEAM_ID) return doc(db, 'users', uid, sub, sanitizeId(docId));
  return doc(db, 'users', uid, 'teams', sanitizeId(teamId), sub, sanitizeId(docId));
}

export function entriesColPath(uid: string, teamId: string, weekId: string): string {
  if (!teamId || teamId === DEFAULT_TEAM_ID) {
    return `users/${uid}/weeklySchedules/${sanitizeId(weekId)}/entries`;
  }
  return `users/${uid}/teams/${sanitizeId(teamId)}/weeklySchedules/${sanitizeId(weekId)}/entries`;
}

export function entriesCol(uid: string, teamId: string, weekId: string) {
  if (!teamId || teamId === DEFAULT_TEAM_ID) {
    return collection(db, 'users', uid, 'weeklySchedules', sanitizeId(weekId), 'entries');
  }
  return collection(
    db,
    'users',
    uid,
    'teams',
    sanitizeId(teamId),
    'weeklySchedules',
    sanitizeId(weekId),
    'entries'
  );
}

export function entryDoc(uid: string, teamId: string, weekId: string, entryId: string) {
  if (!teamId || teamId === DEFAULT_TEAM_ID) {
    return doc(db, 'users', uid, 'weeklySchedules', sanitizeId(weekId), 'entries', sanitizeId(entryId));
  }
  return doc(
    db,
    'users',
    uid,
    'teams',
    sanitizeId(teamId),
    'weeklySchedules',
    sanitizeId(weekId),
    'entries',
    sanitizeId(entryId)
  );
}
