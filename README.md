# Sukhochaya HRMS — Sukhochaya Trading Pvt. Ltd.

Unified role-based mobile HRMS (React Native + Expo) and Node.js + PostgreSQL backend covering all 12 workforce modules—built with integer-paise payroll math, Indian statutory compliance (EPF, ESIC, PT, TDS), cross-midnight factory shift attribution, offline mobile check-in, and biometric scanner synchronization.

## Monorepo Architecture

- [`packages/shared`](packages/shared): Shared Zod schemas, enums, integer-paise arithmetic, IST calendar/shift-window helpers, and Indian statutory slab tables.
- [`apps/api`](apps/api): Fastify v5 + TypeScript + Prisma + PostgreSQL 16 + Redis/BullMQ REST & SSE backend.
- [`apps/mobile`](apps/mobile): React Native (Expo Router) mobile app implementing the **Tactile Ledger** UI for Employee, Manager, and HR/Admin roles.
- [`apps/biometric-agent`](apps/biometric-agent): On-premise factory sync service with HMAC-SHA256 signing and offline disk buffer.
- [`system-design`](system-design): Complete architecture, UI/UX, schema, API, business logic edge-case, security, and QA specifications.
- [`scripts`](scripts): Automated AES-256-encrypted PostgreSQL backup and monthly restore-drill scripts.

## Quick Start (Local Development)

```bash
# 1. Start PostgreSQL 16, Redis 7, and MinIO
docker compose up -d

# 2. Install workspace dependencies
pnpm install

# 3. Configure environment
cp .env.example apps/api/.env

# 4. Generate Prisma client, run migrations, and seed Sukhochaya sample data
pnpm db:generate
pnpm db:migrate
pnpm db:seed

# 5. Start API server
pnpm dev:api

# 6. Start React Native mobile app (in another terminal)
pnpm --filter @sukhochaya/mobile start
```

## Seeded Demo Accounts (Password: `Sukhochaya@2026`)

| Role | Phone | Email |
|---|---|---|
| Super Admin | `+919830000001` | `admin@sukhochaya.in` |
| HR Admin | `+919830000002` | `hr@sukhochaya.in` |
| Plant Manager | `+919830000003` | `plant.mgr@sukhochaya.in` |
| Factory Operator | `+919830000004` | `ramesh.das@sukhochaya.in` |
| Field Sales | `+919830000005` | `priya.sen@sukhochaya.in` |

## Verification Commands

```bash
pnpm db:validate
pnpm build
pnpm typecheck
pnpm test
```
