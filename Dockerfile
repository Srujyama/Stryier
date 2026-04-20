# ── Stage 1: Build React SPA with pnpm ──
FROM public.ecr.aws/docker/library/node:20-slim AS frontend
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY src/ ./src/
COPY public/ ./public/
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json ./
RUN pnpm run build

# ── Stage 2: Build Astro marketing site with npm ──
FROM public.ecr.aws/docker/library/node:20-slim AS marketing
WORKDIR /app/marketing
COPY marketing/package.json marketing/package-lock.json ./
RUN npm ci
COPY marketing/ ./
RUN npm run build

# ── Stage 3: Python backend + serve both built frontends ──
FROM public.ecr.aws/docker/library/python:3.11-slim
WORKDIR /app

# Install Python deps
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

# Copy backend code
COPY backend/ /app/backend/

# Copy built React SPA from stage 1
COPY --from=frontend /app/dist /app/dist

# Copy built Astro marketing from stage 2 — backend/main.py resolves
# /marketing/dist BEFORE falling through to the React SPA, so any path
# Astro emits a folder for is owned by Astro.
COPY --from=marketing /app/marketing/dist /app/marketing/dist

# Create non-root user for security
RUN useradd -m -u 1000 appuser

# Create persistent data directory (mounted as a host volume in production)
# Also give appuser ownership of the app directory (for local data/files dirs)
RUN mkdir -p /data && chown appuser:appuser /data \
    && chown -R appuser:appuser /app/backend

WORKDIR /app/backend

# Switch to non-root user
USER appuser

ENV PORT=8080
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8080/api/health')" || exit 1

CMD ["python", "main.py"]
