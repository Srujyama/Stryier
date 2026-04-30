import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Firebase web config — env vars override hardcoded defaults.
// These are public client-side Firebase keys (not secrets), safe to embed
// in the bundle (Google docs explicitly call this out — Firebase enforces
// project access via Auth rules, not key secrecy). Defaults point at the
// production project; override with VITE_FIREBASE_* to target a different
// Firebase project from dev/staging.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyC9hqzATBmnwUKm4F0b8GLXvIASoQbwXbA",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "stryda-f9569.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "stryda-f9569",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "stryda-f9569.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "1019169631858",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:1019169631858:web:5b1f68aeb9da823b3d5ceb",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-KZL2W0J8YH",
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
