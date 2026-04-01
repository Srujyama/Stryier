import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Firebase config — env vars override hardcoded defaults.
// These are public client-side Firebase keys (not secrets), safe to embed in the bundle.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyCyszLMM9Mu6Twzeu8mByIfWR58nzPRN84",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "zapier-dac4e.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "zapier-dac4e",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "zapier-dac4e.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "36585501469",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:36585501469:web:685fe8465314e1d9a167f4",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-PCQK9V5RQ8",
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
