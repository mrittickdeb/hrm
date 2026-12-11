# Sukhochaya HRMS — Implementation Roadmap & Antigravity IDE Build Guide

This guide translates the system design into an exact, sequential build plan for **Antigravity IDE**. Follow each milestone strictly in order, passing the verification gate before starting the next phase.

---

## 1. Local Infrastructure & Monorepo Bootstrap (Milestone 0)

### 1.1 Local Services (`docker-compose.yml`)
Spin up isolated local replicas of production dependencies:
- **PostgreSQL 16** (port `5432`, user `hrm`, db `sukhochaya_hrms`)
- **Redis 7** (port `6379`)
- **MinIO** (S3-compatible object storage, ports `9000` / `9001`, private bucket `sukhochaya-hrms-docs`)

### 1.2 Exact Package Stack
- **Root:** `pnpm` workspaces + `turbo` + `typescript@5.x`
- **`packages/shared`:** `zod`, `date-fns`, `date-fns-tz` (for deterministic `Asia/Kolkata` helpers)
- **`apps/api`:** `fastify`, `@fastify/cors`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/jwt`, `prisma`, `@prisma/client`, `bullmq`, `ioredis`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `argon2`, `pino`, `exceljs`, `pdfkit`, `vitest`, `supertest`, `fast-check`
- **`apps/mobile`:** `expo`, `expo-router`, `expo-secure-store`, `expo-local-authentication`, `expo-location`, `expo-camera`, `expo-haptics`, `expo-notifications`, `expo-file-system`, `expo-sharing`, `@tanstack/react-query`, `zustand`, `react-native-mmkv`, `@shopify/flash-list`, `lucide-react-native`, `jest-expo`, `@testing-library/react-native`

---

## 2. Phase-by-Phase Build Milestones

### Phase 1: Core Platform, Employee, Attendance & Payroll (MVP Core)
1. **Milestone 1A — Database, Auth & Shared Package:**
   - Initialize `packages/shared` (enums, error codes, integer-paise money helpers, IST date helpers, Indian PT/EPF/ESIC constants).
   - Apply full Prisma schema (`02-database-schema-and-data-model.md`) + `prisma/seed.ts` (Super Admin, HR Admin, 2 Managers, 10 mixed Factory & Office Employees, 3 Shift Templates, Holidays, Leave Policies).
   - Implement Auth (`/login`, `/refresh` with reuse detection, `/mpin`), RBAC `AccessScope` middleware, `AuditLog` transactional helper, and S3 presigned URL service.
   - *Gate:* Auth & RBAC Supertest suite passes.
2. **Milestone 1B — UI Foundation & Auth Screens:**
   - Build `apps/mobile/src/theme/tokens.ts` ("Tactile Ledger" palette, typography, spacing) and core primitives (`LedgerCard`, `StatusBadge`, `LedgerKpiStrip`, `SkeletonRow`, `EmptyState`).
   - Build Login, Force Password Change, MPIN/Biometric Lock, and Role-Adaptive Tab Shells (`Employee`, `Manager`, `HR`).
3. **Milestone 1C — Module 2 (Employees) & Module 3 (Attendance):**
   - Backend: Employee CRUD with atomic `SKC-YYYY-XXXX` generator, Attendance pure `engine/` (cross-midnight attribution, 120s dedup, geofence + mock GPS guard, offline sync, corrections).
   - Mobile: `TimecardPunchPad` (slide/hold-to-punch, offline MMKV queue), Attendance Heatmap Calendar, Correction Request sheet, HR Live Monitor + Employee Directory & Registration Wizard.
   - *Gate:* `attendance.engine.test.ts` + offline sync integration tests pass.
4. **Milestone 1D — Module 6 (Payroll) & Module 1 (Phase 1 Dashboard):**
   - Backend: Pure `payroll.engine.ts` (pro-rata, mid-month revisions, OT, EPF, ESIC 6-month lock-in, PT slabs, TDS projection, net-pay >= 0 guard), BullMQ worker, PDFKit Payslip generator, Payroll Lock & Attendance Freeze.
   - Mobile: HR Payroll Stepper, Salary Structure Configurator, `PayslipLedgerSheet` + PDF download/share, Role Dashboards.
   - *Gate:* `payroll.engine.test.ts` (including `fast-check` property tests) reaches **100% branch coverage**.

### Phase 2: Leave, Shifts & Performance
1. **Milestone 2A — Module 4 (Leave Management):**
   - Implement `leave.engine.ts` (Sandwich rule, half-day overlap checks, accrual rules, transactional `SELECT ... FOR UPDATE` balance reservation).
   - Build Apply Leave sheet with live `POST /leaves/preview` breakdown, `ApprovalActionCard` with dept coverage impact warning, Holiday Calendar.
   - *Gate:* Concurrent double-booking race test & sandwich leave integration tests pass.
2. **Milestone 2B — Module 5 (Shift Management):**
   - Shift Templates, Weekly/Monthly Roster Grid, Rotational Pattern generator (`A -> B -> C`), Shift Swap workflow.
   - *Gate:* Night-shift roster + attendance integration test passes.
3. **Milestone 2C — Module 7 (Performance Management):**
   - KPI Templates, `100%` weight validation, Self-score + Manager evaluation scorecard, Recognition Wall badges.

### Phase 3: Tasks, ESS & Notifications
1. **Milestone 3A — Module 8 (Tasks):**
   - Task board/list, priorities, comments, BullMQ 24h deadline reminder cron.
2. **Milestone 3B — Module 10 (ESS) & Module 11 (Notifications & Circulars):**
   - HR Helpdesk requests (with profile update auto-apply), Push notification registration + deep-linking, Announcements with `"Acknowledge"` receipt tracking.

### Phase 4: Recruitment & Analytics
1. **Milestone 4A — Module 9 (Recruitment):**
   - Job Postings, Candidate Pipeline, Resume presigned viewer, Interview scorecard, Atomic **"Onboard as Employee"** transaction.
2. **Milestone 4B — Module 12 (Reports & Analytics):**
   - BullMQ async ExcelJS & PDFKit report workers (`Attendance Muster`, `Overtime`, `Salary Register`, `PF ECR`, `ESI Challan`, `Dept Productivity`), Mobile Report Gallery + Share Sheet.

### Phase 5: Biometric Hardware Agent, Backups & Hardening
1. **Milestone 5A — `apps/biometric-agent`:**
   - Polling/ADMS reader, HMAC-SHA256 signed batch uploader, local SQLite cursor & offline queue, HR Dead-Letter alert for unmapped biometric IDs.
2. **Milestone 5B — Automated Backups, Security Audit & Maestro E2E:**
   - Daily encrypted `pg_dump` script, S3 restore drill, full RBAC negative test sweep, Maestro E2E suite on Android emulator.

---

## 3. Recommended First Prompt to Kick Off Phase 1 in Antigravity IDE

Once you are ready to start coding in this workspace, tell Antigravity IDE:

> *"Follow `system-design/00-README-architecture-overview.md`, `02-database-schema-and-data-model.md`, and `07-implementation-roadmap-and-agent-guide.md`. Scaffold Milestone 0 and Milestone 1A (docker-compose, pnpm monorepo, `packages/shared`, Prisma schema + seed, Fastify auth/RBAC/audit foundation) and run all TypeScript checks and auth/RBAC tests."*
