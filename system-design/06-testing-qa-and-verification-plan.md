# Sukhochaya HRMS — Testing, QA & Verification Plan

> **Zero-Bug Policy:** No module is considered complete until its pure engine tests, API integration tests, RBAC negative tests, and mobile UI/E2E tests pass in CI with `tsc --noEmit` and zero lint errors.

---

## 1. Test Pyramid & Coverage Gates

| Layer | Tools | Scope | Required Gate |
|---|---|---|---|
| **Static Type & Lint** | `tsc --noEmit`, ESLint, Prisma `validate` | `packages/shared`, `apps/api`, `apps/mobile` | Zero errors, zero `any` in payroll/attendance |
| **Pure Engine Unit Tests** | `Vitest` + `fast-check` (property-based) | Payroll math, PF/ESI/PT/TDS, Shift-day attribution, Leave sandwich rule | **100% branch coverage** on `engine/` files |
| **API Integration Tests** | `Vitest` + `Supertest` + Testcontainers (Postgres + Redis) | All REST endpoints, DB transactions, row locks, idempotency keys | All CRUD + error paths + concurrency tests pass |
| **RBAC & Security Tests** | `Vitest` + `Supertest` | Cross-tenant/cross-role access denial, PII masking, HMAC replay | Every protected route verified with unauthorized role |
| **Mobile Component & Store Tests** | `Jest` + React Native Testing Library (`RNTL`) | `TimecardPunchPad`, `ApprovalActionCard`, offline queue store | Key interactive flows & edge states verified |
| **Mobile E2E Flows** | `Maestro` (Android Emulator / iOS Simulator) | Real end-to-end taps across Employee, Manager, HR journeys | Smoke + critical paths pass before release |

---

## 2. Mandatory Edge-Case Test Matrix

### 2.1 Payroll Engine Unit Test Cases (`payroll.engine.test.ts`)
1. **Leap Year vs 28/30/31-Day Months:** Exact pro-rata for Feb 2024 (29 days), Feb 2026 (28 days), Apr (30 days), Dec (31 days).
2. **Mid-Month Joiner & Exit:** Joining on `15th` = `17/31` payable days (not 14 LOP days); Exit on `20th` = `20/31` payable days.
3. **Mid-Month Salary Revision:** Old structure `1st–15th` + New structure `16th–30th` summed accurately to nearest paise.
4. **EPF Edge Cases:**
   - Basic `₹12,000` -> PF 12% = `₹1,440` EE, EPS 8.33% = `₹1,000`, EPF diff = `₹440`.
   - Basic `₹22,000` with `isPfCappedAt15k = true` -> capped at `₹15,000` (`₹1,800`).
   - Basic `₹22,000` with `isPfCappedAt15k = false` -> uncapped (`₹2,640`).
5. **ESIC 6-Month Lock-In Edge Case:**
   - Base Gross `₹19,500` in April (`esicLocked = true`), earns `₹4,000` OT in June (`grossEarned = ₹23,500`) -> ESIC **must still deduct** `0.75%` of `₹23,500` rounded up!
   - Base Gross `₹22,000` from start -> ESIC `₹0`.
6. **Maharashtra PT February Rule:** `₹200` Apr–Jan, `₹300` in Feb.
7. **Zero Negative Net Pay Guard:** Heavy advance EMI + LOP must cap EMI recovery so `netPayPaise >= 0` and carry forward unpaid advance balance.
8. **Property-Based Invariant (`fast-check`):** For *any* random valid salary/attendance inputs: `grossEarnedPaise - totalDeductionsPaise === netPayPaise` and `netPayPaise >= 0`.

### 2.2 Attendance & Shift Engine Unit Test Cases (`attendance.engine.test.ts`)
1. **Cross-Midnight Night Shift (`22:00 – 06:00`):** Punch IN `Dec 10 21:55 IST`, Punch OUT `Dec 11 06:08 IST` -> Single `AttendanceDaily` on `Dec 10` (`PRESENT`, `netWorked = 463m`, `overtime = 0` or exact).
2. **Biometric Double-Tap:** Two punches 45 seconds apart -> Second marked `isIgnoredDuplicate = true`, not paired as `OUT`.
3. **4-Punch Lunch Break:** `09:00, 13:00, 13:45, 18:00` -> `netWorked = 8h 15m` (not `9h 00m`).
4. **Odd Punches / Missing Out:** Single IN punch past cutoff -> `MISSING_OUT_PUNCH` warning surfaced in Payroll pre-check.
5. **Overtime Slab Rounding:** `25m` extra -> `0m` OT; `42m` extra -> `30m` OT (`15m` floor).
6. **Offline Replay After Month Lock:** Offline punch from locked month rejected cleanly with `PAYROLL_PERIOD_LOCKED`.

### 2.3 Leave Engine Unit Test Cases (`leave.engine.test.ts`)
1. **Sandwich Rule:** Leave Fri + Mon with Sat/Sun Weekly Off -> `sandwichDays = 2.0`, `totalDays = 4.0`.
2. **Half-Day Overlap Prevention:** `FIRST_HALF` + `FIRST_HALF` rejected; `FIRST_HALF` + `SECOND_HALF` on same day allowed.
3. **Concurrent Approval Race Test:** Two parallel `POST /leaves/requests` with `1.0` balance remaining -> One succeeds, one returns `409 INSUFFICIENT_LEAVE_BALANCE` (tested with `Promise.all` against real Postgres!).

---

## 3. RBAC & Security Integration Tests

Run automated tests verifying every sensitive boundary:
- `EMPLOYEE` calling `GET /payroll/runs`, `POST /employees`, `POST /attendance/manual`, or `GET /employees/<other_id>` -> Must return `403 FORBIDDEN`.
- `MANAGER` calling `GET /employees/<other_dept_id>` -> Must return `403 FORBIDDEN`.
- `MANAGER` reading subordinate profile via `GET /employees/:subId` -> Must **not** contain `panNumber`, `aadhaarEncrypted`, `bankAccountNumber`, or `salaryStructures`.
- `POST /biometric/ingest` with expired timestamp (`> 5 mins`) or invalid HMAC -> `401 UNAUTHORIZED`.
- Refresh token reuse after rotation -> Revokes token family (`401 TOKEN_REUSE_DETECTED`).

---

## 4. Mobile End-to-End (Maestro) Critical Flows

1. `e2e/01-employee-punch-and-ess.yaml`: Login -> Setup MPIN -> Slide-to-Check-In -> Verify Today's status updates -> Apply 1-day CL -> Open Payslips tab -> Verify Net Pay rendered.
2. `e2e/02-manager-approval-flow.yaml`: Login as Manager -> Tap Approvals badge -> Inspect Impact Warning -> Approve Leave -> Verify badge decrements -> Assign Task to subordinate.
3. `e2e/03-hr-payroll-cycle.yaml`: Login as HR -> Open Payroll Cockpit -> Trigger Monthly Run -> Inspect employee breakdown -> Lock Payroll -> Verify Attendance Manual Edit is now blocked for that month.
4. `e2e/04-offline-punch-recovery.yaml`: Toggle airplane mode -> Check in -> Verify `"Saved Offline"` amber banner -> Restore network -> Verify automatic sync & deduplication.
