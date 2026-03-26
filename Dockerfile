# ── Stage 1: Build React frontend ──
FROM node:20-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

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

# Set working directory to backend
WORKDIR /app/backend

# Fly.io uses PORT env var
ENV PORT=8080
EXPOSE 8080

CMD ["python", "main.py"]
