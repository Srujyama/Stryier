import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Firebase config — uses environment variables in production, hardcoded defaults only in dev.
// In production builds, VITE_FIREBASE_API_KEY should always be set via CI/CD env.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || (import.meta.env.DEV ? "AIzaSyCyszLMM9Mu6Twzeu8mByIfWR58nzPRN84" : (() => { throw new Error('VITE_FIREBASE_API_KEY is required in production'); })()),
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || (import.meta.env.DEV ? "zapier-dac4e.firebaseapp.com" : ""),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || (import.meta.env.DEV ? "zapier-dac4e" : ""),
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || (import.meta.env.DEV ? "zapier-dac4e.firebasestorage.app" : ""),
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || (import.meta.env.DEV ? "36585501469" : ""),
  appId: import.meta.env.VITE_FIREBASE_APP_ID || (import.meta.env.DEV ? "1:36585501469:web:685fe8465314e1d9a167f4" : ""),
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "",
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
