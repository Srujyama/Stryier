import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';

const firebaseConfig = {
  apiKey: "AIzaSyCyszLMM9Mu6Twzeu8mByIfWR58nzPRN84",
  authDomain: "zapier-dac4e.firebaseapp.com",
  projectId: "zapier-dac4e",
  storageBucket: "zapier-dac4e.firebasestorage.app",
  messagingSenderId: "36585501469",
  appId: "1:36585501469:web:685fe8465314e1d9a167f4",
  measurementId: "G-PCQK9V5RQ8",
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
