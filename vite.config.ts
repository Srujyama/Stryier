import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import babel from '@rolldown/plugin-babel'

// The React Compiler auto-memoizes component output so we don't have to sprinkle
// useMemo/useCallback everywhere. Heavy pages like CostControlPage benefit most.
// Safe opt-in: the compiler only touches components that follow the Rules of React.
// @vitejs/plugin-react v6 dropped its babel option, so we run the compiler as a
// separate @rolldown/plugin-babel stage scoped to .tsx/.jsx files under src/.
const ReactCompilerConfig = { target: '19' };

export default defineConfig({
  plugins: [
    react(),
    babel({
      include: /src\/.*\.[jt]sx$/,
      plugins: [['babel-plugin-react-compiler', ReactCompilerConfig]],
    }),
    tailwindcss(),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
  build: {
    rollupOptions: {
      // @sentry/react is an optional runtime dep. ErrorBoundary imports it
      // dynamically inside a .catch() so the boundary works whether or not
      // Sentry is installed in a given build. Marking it external stops the
      // bundler from trying to resolve it at build time — at runtime the
      // dynamic import rejects and the .catch() no-ops.
      external: ['@sentry/react'],
      output: {
        manualChunks(id) {
          // Bundle all lucide-react icons into a single chunk
          if (id.includes('lucide-react')) return 'icons';
          // Split Firebase so landing/auth pages don't pay for Firestore on first paint.
          // Auth is needed for login; Firestore only after the user is signed in.
          if (id.includes('@firebase/firestore') || id.includes('firebase/firestore')) {
            return 'firebase-firestore';
          }
          if (id.includes('@firebase/auth') || id.includes('firebase/auth')) {
            return 'firebase-auth';
          }
          if (id.includes('@firebase/app') || id.includes('firebase/app')) {
            return 'firebase-core';
          }
        },
      },
    },
  },
})
