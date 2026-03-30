# ── Stage 1: Build React frontend with pnpm ──
FROM node:20-slim AS frontend
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY src/ ./src/
COPY public/ ./public/
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json ./
RUN pnpm run build

# ── Stage 2: Python backend + serve built frontend ──
FROM python:3.11-slim
WORKDIR /app

# Install Python deps
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

# Copy backend code
COPY backend/ /app/backend/

# Copy built frontend from stage 1
COPY --from=frontend /app/dist /app/dist

# Create persistent data directory (mounted as Fly volume in production)
RUN mkdir -p /data

WORKDIR /app/backend

ENV PORT=8080
EXPOSE 8080

CMD ["python", "main.py"]
