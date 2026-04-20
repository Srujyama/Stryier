import { create } from 'zustand';
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInAnonymously,
  signOut,
  onAuthStateChanged,
  updateProfile,
  sendPasswordResetEmail,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
// NOTE: firestoreApi is lazy-imported below. Firestore SDK is ~55KB gz and is
// only needed once a user signs in — loading it eagerly would block landing/auth
// page paint for visitors who never log in. See lazy imports inside init().

// ── Debug logger (dev only) ──
const isDev = import.meta.env.DEV;
const log = (tag: string, ...args: unknown[]) => {
  if (!isDev) return;
  const ts = new Date().toISOString().slice(11, 23);
  console.log(`%c[AUTH ${ts}] ${tag}`, 'color: #a78bfa; font-weight: bold;', ...args);
};

// ── Map Firebase error codes to user-friendly messages ──
function friendlyAuthError(e: unknown): string {
  const code = (e as { code?: string }).code;
  switch (code) {
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please try again later.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your connection.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed. Please try again.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked. Please allow popups for this site.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    default:
      return (e as Error).message || 'An unexpected error occurred.';
  }
}

export interface AppUser {
  uid: string;
  email: string | null;
  name: string | null;
  photoURL: string | null;
  isGuest: boolean;
}

interface AuthState {
  user: AppUser | null;
  firebaseUser: FirebaseUser | null;
  loading: boolean;
  initializing: boolean;
  error: string | null;
  resetSent: boolean;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, name: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  guestLogin: () => Promise<void>;
  logout: () => Promise<void>;
  init: () => () => void;
  clearError: () => void;
}

function toAppUser(u: FirebaseUser): AppUser {
  return {
    uid: u.uid,
    email: u.email,
    name: u.displayName,
    photoURL: u.photoURL,
    isGuest: u.isAnonymous,
  };
}

// Track if listener is already registered (module-level, survives HMR better)
let listenerRegistered = false;
let unsubscribe: (() => void) | null = null;

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  firebaseUser: null,
  loading: false,
  initializing: true,
  error: null,
  resetSent: false,

  init: () => {
    if (listenerRegistered) {
      log('init', 'Already registered, skipping');
      return () => {};
    }
    listenerRegistered = true;
    log('init', 'Registering onAuthStateChanged listener');

    unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        log('onAuthStateChanged', 'USER SIGNED IN', {
          uid: fbUser.uid,
          email: fbUser.email,
          isAnonymous: fbUser.isAnonymous,
          displayName: fbUser.displayName,
        });
        const appUser = toAppUser(fbUser);
        set({ user: appUser, firebaseUser: fbUser, initializing: false, loading: false });
        log('onAuthStateChanged', 'State set:', { user: appUser.uid, initializing: false, loading: false });

        // Guest users get demo data seeded; real users get a clean profile.
        // Lazy-import firestoreApi so Firestore SDK stays out of the initial bundle
        // until a user is actually authenticated.
        if (fbUser.isAnonymous) {
          // Seed demo data in background — non-blocking, with short timeout
          // The UI works immediately from demoData.ts local imports
          Promise.race([
            import('../api/firestoreApi').then(m => m.seedDemoDataIfNeeded()),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Seed timeout')), 5000)),
          ])
            .then(() => log('seed', 'Demo data seeded for guest', fbUser.uid))
            .catch(e => log('seed', 'Seed skipped (non-fatal):', e));
        } else {
          import('../api/firestoreApi')
            .then(m => m.createUserProfile())
            .then(() => log('profile', 'User profile ensured for', fbUser.uid))
            .catch((e: Error) => log('profile', 'Profile error:', e));
        }
      } else {
        log('onAuthStateChanged', 'NO USER (signed out)');
        set({ user: null, firebaseUser: null, initializing: false, loading: false });
      }
    });

    return () => {
      if (unsubscribe) {
        log('cleanup', 'Unsubscribing listener');
        unsubscribe();
        listenerRegistered = false;
        unsubscribe = null;
      }
    };
  },

  loginWithGoogle: async () => {
    log('loginWithGoogle', 'Starting...');
    set({ loading: true, error: null });
    try {
      const result = await signInWithPopup(auth, googleProvider);
      log('loginWithGoogle', 'Success:', result.user.uid);
    } catch (e: unknown) {
      const msg = friendlyAuthError(e);
      log('loginWithGoogle', 'ERROR:', msg);
      set({ error: msg, loading: false });
    }
  },

  loginWithEmail: async (email, password) => {
    log('loginWithEmail', 'Starting for', email);
    set({ loading: true, error: null });
    try {
      const result = await signInWithEmailAndPassword(auth, email, password);
      log('loginWithEmail', 'Success:', result.user.uid);
    } catch (e: unknown) {
      const msg = friendlyAuthError(e);
      log('loginWithEmail', 'ERROR:', msg);
      set({ error: msg, loading: false });
    }
  },

  registerWithEmail: async (email, password, name) => {
    log('registerWithEmail', 'Starting for', email);
    set({ loading: true, error: null });
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: name });
      log('registerWithEmail', 'Success:', cred.user.uid);
    } catch (e: unknown) {
      const msg = friendlyAuthError(e);
      log('registerWithEmail', 'ERROR:', msg);
      set({ error: msg, loading: false });
    }
  },

  resetPassword: async (email) => {
    log('resetPassword', 'Sending reset email to', email);
    set({ loading: true, error: null, resetSent: false });
    try {
      await sendPasswordResetEmail(auth, email);
      log('resetPassword', 'Reset email sent to', email);
      set({ resetSent: true, loading: false });
    } catch (e: unknown) {
      const msg = friendlyAuthError(e);
      log('resetPassword', 'ERROR:', msg);
      set({ error: msg, loading: false });
    }
  },

  guestLogin: async () => {
    log('guestLogin', 'Starting anonymous sign-in...');
    set({ loading: true, error: null });

    // Safety: clear loading after 8 seconds no matter what
    const safetyTimer = setTimeout(() => {
      if (useAuthStore.getState().loading) {
        log('guestLogin', 'Safety timeout — clearing loading state');
        set({ loading: false });
      }
    }, 8000);

    try {
      const result = await signInAnonymously(auth);
      clearTimeout(safetyTimer);
      log('guestLogin', 'signInAnonymously returned:', result.user.uid, 'isAnonymous:', result.user.isAnonymous);
      // onAuthStateChanged will set user and clear loading
    } catch (e: unknown) {
      clearTimeout(safetyTimer);
      const msg = friendlyAuthError(e);
      log('guestLogin', 'ERROR:', msg, e);
      set({ error: msg, loading: false });
    }
  },

  logout: async () => {
    log('logout', 'Signing out...');
    await signOut(auth);
    // Drop the cached post-login destination so the next signed-in user
    // re-checks whether they've completed onboarding.
    try {
      sessionStorage.removeItem('stryda_post_login_dest');
      sessionStorage.removeItem('stryda_post_login_intent');
    } catch { /* ignore */ }
    set({ user: null, firebaseUser: null, error: null, resetSent: false });
    log('logout', 'Done');
  },

  clearError: () => set({ error: null, resetSent: false }),
}));
