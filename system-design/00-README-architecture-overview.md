# Sukhochaya HRMS — System Architecture & Engineering Overview

**Client:** Sukhochaya Trading Pvt. Ltd.  
**Product:** Sukhochaya HRMS (Unified Role-Based Mobile App + Backend API + Biometric Sync Agent)  
**Platforms:** React Native (Android & iOS) · Node.js Backend · PostgreSQL  
**Workforce Profile:** Mixed workforce — factory/warehouse floor staff (shift-based, biometric/geofenced check-in, overtime-eligible) and office/sales staff (fixed/flexible shifts, mobile check-in, field visits).

---

## 1. Executive Summary & Goals

Sukhochaya Trading Pvt. Ltd. currently manages employee records, attendance, shifts, leave, and payroll via manual Excel spreadsheets. This creates recurring operational risks:
- Manual formula errors in PF, ESI, TDS, overtime, and Loss of Pay (LOP) deductions.
- Delayed payroll closing due to reconciling biometric/manual registers at month-end.
- Zero self-service visibility for employees (payslips, leave balances, attendance corrections).
- No unified audit trail, role isolation, or document security.

This system design defines a **production-grade, bug-resistant, multi-role HRMS** built around:
1. **Single React Native Mobile App, Role-Adaptive UX**: One app binary (`Sukhochaya HRMS`) that dynamically adapts navigation, dashboards, and actions based on user roles (`EMPLOYEE`, `MANAGER`, `HR_ADMIN`, `SUPER_ADMIN`).
2. **Deterministic Backend Core**: Strictly typed Node.js + TypeScript API backed by PostgreSQL with integer-paise monetary math, immutable payroll snapshots, and database-enforced invariants.
3. **Real-World Edge-Case Resilience**: Built specifically for Indian manufacturing & trading realities (night/cross-midnight shifts, biometric double-punches, sandwich leave rules, ESIC 6-month contribution lock-in, offline factory check-ins, and mid-month salary revisions).
4. **Bespoke Industrial-Editorial UI**: A crisp, high-contrast, tactile mobile interface designed for quick thumb operation by factory workers and fast tabular review by HR—completely free of generic "AI-generated" neon gradients or cluttered cards.

---

## 2. Technology Stack

| Layer | Choice | Why This Choice |
|---|---|---|
| **Mobile App** | **React Native (Expo SDK 52+, TypeScript)** | Single codebase for Android/iOS, OTA updates via EAS, native Keychain/Keystore, Camera/Biometrics/Location APIs, deterministic build pipeline. |
| **Mobile Navigation** | **Expo Router (Typed file-based) + Role Guards** | Clean deep-linking for push notifications (e.g., tapping a leave notification opens the exact approval sheet). |
| **Mobile State & Sync** | **TanStack Query v5 + Zustand + MMKV** | Instant offline cache for profiles/payslips, optimistic UI, persistent offline punch queue in encrypted MMKV. |
| **Mobile Styling & Lists** | **NativeWind v4 (or StyleSheet tokens) + FlashList** | Design-token consistency + 60fps scrolling on long employee/attendance lists on budget Android devices. |
| **Backend Runtime** | **Node.js 22 LTS + TypeScript (`strict: true`)** | Fast, unified TypeScript ecosystem with shared Zod validation schemas. |
| **API Framework** | **Fastify v5** | High throughput, native schema validation hooks, clean plugin encapsulation, low overhead. |
| **ORM & Database** | **PostgreSQL 16 + Prisma ORM** | ACID transactions for payroll/leave locks, row-level locking (`SELECT ... FOR UPDATE`), native exclusion/unique constraints, JSONB for audit diffs. |
| **Queue & Cache** | **Redis 7 + BullMQ** | Async heavy jobs: bulk payroll computation, PDF payslip generation, Excel/PDF report exports, push notification fanout, biometric punch ingestion. |
| **File Storage** | **S3-Compatible Object Storage (AWS S3 / Cloudflare R2)** | Encrypted private buckets for employee KYC documents, resumes, generated payslip PDFs, and report exports via time-limited presigned URLs. |
| **PDF & Excel Engine** | **PDFKit / Puppeteer-Core (HTML-to-PDF) + ExcelJS** | Pixel-accurate statutory Indian payslips and multi-sheet formatted Excel registers matching Sukhochaya's accounting needs. |
| **Push & Real-time** | **Expo Push / FCM + APNs + WebSockets (or SSE)** | Instant leave/task notifications and live HR floor-attendance monitor. |
| **Testing Stack** | **Vitest + Supertest + Testcontainers + RNTL + Maestro** | Unit, property-based, API integration (real Postgres), component, and mobile E2E testing. |

---

## 3. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Layer"]
        RN["React Native Mobile App<br/>(Employee / Manager / HR / Admin)"]
        BIO["On-Premise Biometric Devices<br/>(eSSL / ZKTeco / Matrix)"]
        AGENT["Local Biometric Sync Agent<br/>(Node.js Service on Factory PC)"]
        BIO -->|"TCP/LAN Push or DB Poll"| AGENT
    end

    subgraph Edge["API & Realtime Gateway"]
        API["Node.js Fastify API<br/>(REST /api/v1 + SSE/WS)"]
    end

    subgraph Async["Background Workers (BullMQ)"]
        W_PAY["Payroll & PDF Worker"]
        W_NOTIF["Push / Email / Reminder Worker"]
        W_REP["Excel & PDF Report Worker"]
        W_BIO["Biometric Punch Processor"]
    end

    subgraph Data["Persistence & Storage"]
        PG[("PostgreSQL 16<br/>(Primary + Audit + PITR Backups)")]
        REDIS[("Redis 7<br/>(Queues, Rate Limits, Cache)")]
        S3[("Private S3 / R2 Bucket<br/>(Docs, Payslips, Resumes)")]
    end

    RN -->|"HTTPS + JWT + Idempotency-Key"| API
    AGENT -->|"Signed HTTPS HMAC Webhook"| API
    API --> PG
    API --> REDIS
    API --> S3
    REDIS --> W_PAY
    REDIS --> W_NOTIF
    REDIS --> W_REP
    REDIS --> W_BIO
    W_PAY --> PG
    W_PAY --> S3
    W_REP --> PG
    W_REP --> S3
    W_BIO --> PG
    W_NOTIF -->|"FCM / APNs"| RN
```

---

## 4. Monorepo Structure

Using a **pnpm workspace** (or Turborepo) keeps shared types, payroll math constants, and Zod schemas in sync across mobile, backend, and biometric agent.

```text
sukhochaya-hrms/
├── apps/
│   ├── mobile/                     # React Native (Expo) Mobile Application
│   │   ├── app/                    # Expo Router screens grouped by role & module
│   │   │   ├── (auth)/             # Login, MPIN/Biometric unlock, Force Password Change
│   │   │   ├── (tabs)/             # Role-adaptive bottom tabs
│   │   │   ├── modules/            # Feature routes (payroll, recruitment, shifts, etc.)
│   │   ├── src/
│   │   │   ├── theme/              # Design tokens, typography, spacing, colors
│   │   │   ├── components/         # Bespoke UI primitives (LedgerCard, PunchPad, etc.)
│   │   │   ├── features/           # Domain hooks, API queries, offline sync queue
│   │   │   ├── stores/             # Zustand auth/session/offline stores
│   │   │   └── utils/              # IST date helpers, INR paise formatters
│   │   └── e2e/                    # Maestro E2E flows
│   │
│   ├── api/                        # Node.js + Fastify Backend API
│   │   ├── src/
│   │   │   ├── config/             # Env validation (Zod), logger (Pino), constants
│   │   │   ├── plugins/            # Auth JWT, RBAC guard, Rate limiter, Audit hook
│   │   │   ├── modules/            # 12 domain modules + auth, biometric, files, audit
│   │   │   │   ├── dashboard/
│   │   │   │   ├── employees/
│   │   │   │   ├── attendance/
│   │   │   │   ├── leaves/
│   │   │   │   ├── shifts/
│   │   │   │   ├── payroll/
│   │   │   │   ├── performance/
│   │   │   │   ├── tasks/
│   │   │   │   ├── recruitment/
│   │   │   │   ├── ess/
│   │   │   │   ├── notifications/
│   │   │   │   └── reports/
│   │   │   ├── jobs/               # BullMQ queues & workers
│   │   │   └── utils/              # Money math, IST shift-day calc, PDF/Excel builders
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/
│   │   │   └── seed.ts
│   │   └── tests/                  # Unit, integration, property-based & security tests
│   │
│   └── biometric-agent/            # Lightweight Windows/Linux factory bridge service
│       └── src/                    # Reads local biometric DB/ADMS & posts signed batches
│
├── packages/
│   └── shared/                     # Shared across mobile & api
│       ├── src/
│       │   ├── schemas/            # Zod request/response schemas
│       │   ├── enums/              # Roles, statuses, leave types, error codes
│       │   ├── constants/          # Indian statutory limits (EPF/ESI caps, PT slabs)
│       │   └── money/              # Pure integer-paise formatting & rounding helpers
│
├── system-design/                  # This complete architecture & spec folder
├── docker-compose.yml              # Local Postgres 16 + Redis 7 + MinIO (S3)
├── turbo.json
└── package.json
```

---

## 5. Module Map (All 12 Modules + Cross-Cutting Foundations)

| # | Module | Core Purpose | Primary Users |
|---|---|---|---|
| **0** | **Core Platform (Auth, RBAC, Docs, Audit, Backup)** | Identity, role scopes, encrypted document vault, immutable audit trail, DB backups | All + Admin |
| **1** | **Dashboard** | Role-specific operational cockpit (real-time headcount, attendance pulse, payroll summary, KPIs, alerts) | HR/Admin, Manager, Employee |
| **2** | **Employee Management** | Registration, auto Employee ID (`SKC-YYYY-XXXX`), KYC, salary setup, documents, emergency contacts | HR/Admin, Employee (read/limited edit) |
| **3** | **Attendance Management** | Mobile geofenced check-in/out, biometric sync, manual admin override, late/early/half-day/OT tracking, correction workflow | Employee, Manager, HR/Admin |
| **4** | **Leave Management** | CL/SL/EL policies, accrual, sandwich rule, balance ledger, multi-level approval, holiday calendar | Employee, Manager, HR/Admin |
| **5** | **Shift Management** | Shift templates (General, Morning, Evening, Night), weekly/monthly rosters, rotational shifts, shift swap/changes | HR/Admin, Manager, Employee |
| **6** | **Payroll Management** | Salary structures, attendance-linked pro-rata, OT, PF/ESI/PT/TDS deductions, monthly run lock, PDF payslips, payment records | HR/Admin, Employee (ESS download) |
| **7** | **Performance Management** | KPI templates, monthly/quarterly evaluations, productivity score, manager feedback, ratings, recognition badges | Manager, HR/Admin, Employee |
| **8** | **Task & Work Management** | Task assignment, deadlines, priorities, department allocation, progress updates, automated deadline reminders | Manager, Employee, HR/Admin |
| **9** | **Recruitment Management** | Job requisitions, candidate database, resume upload, pipeline stages, interview scheduling, evaluation, 1-click onboarding to Employee | HR/Admin, Manager (Interviewer) |
| **10** | **Employee Self-Service (ESS)** | Dedicated employee hub: profile, attendance log, leave apply/balance, payslips, tasks, ratings, HR helpdesk requests | Employee |
| **11** | **Notifications & Communication** | Push + in-app inbox for attendance, approvals, payroll release, task reminders, announcements, circulars, holidays | All |
| **12** | **Reports & Analytics** | Attendance, overtime, leave, salary register, department headcount, performance, payroll expenditure, Excel/PDF export | HR/Admin, Manager (team scope) |

---

## 6. Phased Delivery Strategy (Zero-Shortcut Production Build)

| Phase | Scope | Exit Criteria (Must Pass Before Next Phase) |
|---|---|---|
| **Phase 1 (MVP Foundation)** | Monorepo, Auth/RBAC, Audit Logs, **Module 2 (Employees)**, **Module 3 (Attendance - Mobile + Manual)**, **Module 6 (Payroll + Payslips)**, Basic **Module 1 (Dashboard)** | 100% unit test pass on payroll/attendance engine; 1 full end-to-end month simulated for 50 mixed factory/office test employees with zero rounding errors. |
| **Phase 2 (Workforce Operations)** | **Module 4 (Leave)**, **Module 5 (Shifts & Rosters)**, **Module 7 (Performance & KPIs)** | Cross-midnight shifts, sandwich leave + payroll LOP integration tests pass; Maestro E2E flows pass for Manager approvals. |
| **Phase 3 (Daily Engagement)** | **Module 8 (Tasks)**, **Module 10 (Complete ESS + HR Requests)**, **Module 11 (Push Notifications, Announcements, Circulars)** | Offline queue sync tested; push notifications verified on physical Android/iOS builds. |
| **Phase 4 (Growth & Insights)** | **Module 9 (Recruitment + Onboarding conversion)**, **Module 12 (Reports & Analytics with Excel/PDF Export)** | Async BullMQ report export handles 5,000+ attendance rows under 5s; recruitment-to-employee onboarding creates valid Employee ID + salary config atomically. |
| **Phase 5 (Hardware & Hardening)** | **Biometric Device Sync Agent**, Automated S3 DB Backups, Security Penetration Checklist, Load Testing | Local agent recovers from 24h internet outage without duplicate punches; backup restore drill verified on clean DB. |

---

## 7. Document Index in This Folder

1. [01-ui-ux-design-system.md](./01-ui-ux-design-system.md) — Anti-AI-slop visual language, tokens, typography, role-based navigation, custom components, and screen-by-screen specs.
2. [02-database-schema-and-data-model.md](./02-database-schema-and-data-model.md) — Complete PostgreSQL / Prisma schema, constraints, indexes, and money/date rules.
3. [03-api-contracts-and-realtime.md](./03-api-contracts-and-realtime.md) — Every REST endpoint, Zod contract, RBAC matrix, pagination, idempotency, and realtime events.
4. [04-core-business-logic-and-edge-cases.md](./04-core-business-logic-and-edge-cases.md) — Exact payroll/PF/ESI/TDS/OT/leave/shift algorithms and exhaustive edge-case handling.
5. [05-security-biometric-and-integrations.md](./05-security-biometric-and-integrations.md) — Security hardening, biometric hardware sync protocol, document vault, audit logs, and backups.
6. [06-testing-qa-and-verification-plan.md](./06-testing-qa-and-verification-plan.md) — Unit, property, integration, E2E, and security test specifications.
7. [07-implementation-roadmap-and-agent-guide.md](./07-implementation-roadmap-and-agent-guide.md) — Step-by-step build instructions and verification gates for Antigravity IDE.
