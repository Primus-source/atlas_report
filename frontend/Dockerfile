FROM node:22-alpine AS builder
WORKDIR /app

# Enable pnpm
RUN corepack enable

# Copy only required files first (better caching)
COPY package.json pnpm-lock.yaml ./

# Install deps
RUN pnpm install --frozen-lockfile

# Copy rest of code
COPY . .

# Build
RUN pnpm run build

# ── Runtime ─────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

# Enable pnpm again (optional but safer)
RUN corepack enable

COPY --from=builder /app/.output ./.output

EXPOSE 3000

CMD ["node", ".output/server/index.mjs"]