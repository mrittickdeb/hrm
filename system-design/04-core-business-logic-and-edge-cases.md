# Sukhochaya HRMS — Core Business Logic, Formulas & Edge Cases

> **Engineering Mandate:** Every calculation below must be implemented as **pure, deterministic TypeScript functions** inside `apps/api/src/modules/*/engine/` (or `packages/shared`) with zero hidden database side-effects so they can be exhaustively unit-tested against edge cases.

---

## 1. Attendance & Shift Engine (Factory + Office Realities)

### 1.1 Shift-Day Attribution (Cross-Midnight Night Shifts)
**Problem:** Factory Night Shift C runs `22:00` to `06:00` next morning. If a worker punches IN at `21:55` on Dec 10 and OUT at `06:08` on Dec 11, naive `DATE(punchTime)` splits their workday across two separate dates and marks both days `MISSING_OUT_PUNCH`.

**Algorithm:**
1. Convert `punchTime` from UTC to `Asia/Kolkata`.
2. Check the employee's `ShiftRoster` for `date(punchTime)` AND `date(punchTime) - 1 day`.
3. If `date - 1 day` has a `ShiftTemplate` with `isCrossMidnight = true` (e.g. `22:00 -> 06:00`), define its **Shift Attribution Window** as `[shiftStart - 3h, shiftEnd + 6h]` (i.e. `Dec 10 19:00` to `Dec 11 12:00`).
4. Any punch falling inside that previous day's active night-shift window attaches to `attendanceDate = Dec 10`, **unless** the employee already has a completed `OUT` punch for Dec 10 and is starting a new shift.
5. For standard day shifts (`startTime < endTime`), attribution window is `[shiftStart - 4h, 23:59:59 IST]`.

### 1.2 Biometric & Mobile Punch Deduplication
**Problem:** Factory workers frequently tap their finger twice on the eSSL scanner within 10 seconds ("Did it beep?").
- **Rule:** When ingesting raw punches sorted by `punchTime ASC`, if a punch occurs within **120 seconds** (`<= 120s`) of the immediately preceding non-ignored punch for the same employee, mark `isIgnoredDuplicate = true`. Do **not** delete it (keep for audit), and exclude it from pairing!

### 1.3 Multi-Punch Pairing & Work Duration
Workers may go out for lunch or tea breaks (4 punches: `IN1, OUT1, IN2, OUT2`).
- **Even punches (`2n`)**: Pair `(P1, P2), (P3, P4), ...`.
  - `grossWorkedMinutes = lastOut - firstIn`
  - `netWorkedMinutes = sum(OUT_i - IN_i)` (or `grossWorkedMinutes - shift.breakMinutes` if only 2 punches exist and `gross > 5h`).
- **Odd punches (`2n + 1`)**:
  - `firstIn = P1`, `lastOut = null` (or last paired out).
  - Status becomes `MISSING_OUT_PUNCH` (for today, shown as `CHECKED_IN` while shift is active; after `shiftEnd + 4h`, flagged `MISSING_OUT_PUNCH`).
  - **Payroll Block Rule:** A payroll run **warns** HR on any unresolved `MISSING_OUT_PUNCH` in that month; HR can either approve a correction, manually enter out-time, or explicitly mark it `HALF_DAY` / `ABSENT`.

### 1.4 Late Arrival, Early Departure, Half-Day & Overtime Rules
Given `shift` (`startTime`, `endTime`, `graceLateMinutes`, `graceEarlyMinutes`, `minHalfDayMinutes`, `minFullDayMinutes`, `overtimeThresholdMins`):
- `lateByMinutes = max(0, minutesDiff(firstIn, shiftStart))`
  - If `lateByMinutes > shift.graceLateMinutes`, status includes `LATE` flag.
  - **Optional Late-Mark Deduction Policy (Configurable):** e.g., every 3 `LATE` days in a month = `0.5` day CL/LOP deduction (evaluated cleanly at month-end payroll without mutating daily history).
- `earlyExitMinutes = max(0, minutesDiff(shiftEnd, lastOut))` (only if `lastOut != null`).
- **Status Classification Precedence:**
  1. Approved `LeaveRequest` (Full Day) -> `ON_LEAVE` (even if Holiday/Weekly Off is sandwiched inside, see Leave Engine).
  2. `Holiday` (not worked) -> `HOLIDAY`.
  3. `WeeklyOff` (not worked) -> `WEEKLY_OFF`.
  4. Missing out-punch past cutoff -> `MISSING_OUT_PUNCH`.
  5. `netWorkedMinutes < shift.minHalfDayMinutes` -> `ABSENT` (unless an approved half-day leave exists -> `HALF_DAY` + `0.5` Leave).
  6. `netWorkedMinutes >= shift.minHalfDayMinutes && netWorkedMinutes < shift.minFullDayMinutes` -> `HALF_DAY`.
  7. `netWorkedMinutes >= shift.minFullDayMinutes` -> `LATE` (if `lateByMinutes > graceLateMinutes`) else `PRESENT`.
- **Overtime Calculation:**
  - Only if `employee.isOvertimeEligible === true`.
  - On normal working day: `rawOT = max(0, netWorkedMinutes - shift.overtimeThresholdMins)`.
  - On `HOLIDAY` or `WEEKLY_OFF` when employee worked `>= minHalfDayMinutes`: entire `netWorkedMinutes` counts as Holiday/Off Overtime (or generates `COMP_OFF` if policy set to Comp-Off instead of cash!).
  - **Minimum OT & Rounding:** Ignore `< 30` mins incidental stay-back (`rawOT < 30 => 0`), then floor to 15-minute slabs (`Math.floor(rawOT / 15) * 15`) so workers aren't paid OT for staying 4 minutes to wash hands.

### 1.5 Mobile Geofence, Mock GPS & Offline Queue Edge Cases
- **Geofence:** Haversine distance between `(lat, lng)` and `Location(lat, lng)`. If `distance > location.geofenceRadius + min(gpsAccuracyMeters, 50)`:
  - For `OFFICE_FIXED` / `FACTORY_SHIFT`: either **block** punch (strict mode) or **allow with `isWithinGeofence = false` flag** for Manager review (configurable per employee—`FIELD_SALES` always allowed with GPS tag).
- **Mock Location Guard:** Android `Location.mocked === true` or impossible travel speed (`> 200 km/h` between two punches 10 mins apart) sets `isMockLocation = true`, rejects punch (or alerts HR).
- **Offline Queue Replay:** Mobile stores `clientOfflineId` + signed local monotonic/device timestamp. When synced later:
  - Server rejects punches dated in a **locked payroll month**.
  - Server flags punches whose `deviceTime` differs from server upload time by `> 24 hours` for HR verification (prevents changing phone system clock!).

---

## 2. Leave Management Engine

### 2.1 Leave Types & Accrual Edge Cases
- **CL (Casual Leave)** & **SL (Sick Leave)**: Front-loaded annually on Jan 1 (or pro-rated for mid-year joiners: `roundToHalf((remainingMonths / 12) * annualQuota)` — e.g. joining before 15th counts that month, after 15th starts next month).
- **EL (Earned Leave)**: Accrued monthly (`1.25` days/month) ONLY if employee worked `>= 15` payable days in that month (per Indian Factories Act / Shops & Establishments norms).
- **Mid-Year Probation Rule:** Configurable flag restricting `CL`/`EL` usage during `PROBATION` (automatically routes to `LOP` if probationer applies, or allows `SL`).

### 2.2 Sandwich Rule Calculation
If `policy.applySandwichRule === true` (typically for `CL` or `EL`, usually disabled for `SL`):
- Suppose Friday (`Dec 11`) and Monday (`Dec 14`) are applied as Leave, and `Dec 12–13` are Weekly Off / Holiday.
- Because both the day immediately **before** and immediately **after** the Weekly Off/Holiday block are leave/absent days, `Dec 12` and `Dec 13` are counted as `sandwichDays = 2.0`, making `totalDays = 4.0`.
- **Preview Transparency:** `POST /leaves/preview` **always** breaks down `{ workingDays: 2.0, sandwichDays: 2.0, totalDays: 4.0 }` *before* the employee submits so there are zero surprises.

### 2.3 Overlap, Half-Day & Negative Balance Edge Cases
1. **Overlapping Requests:** Before creating a `LeaveRequest`, query `LeaveRequest` for same `employeeId` with `status IN ('PENDING', 'APPROVED')` and date intersection `(startDate <= reqEnd AND endDate >= reqStart)`. Half-day on the same day is only allowed if `isStartHalfDay` covers Morning (`FIRST_HALF`) and existing covers Afternoon (`SECOND_HALF`).
2. **Half-Day Leave + Attendance Interaction:** If an employee takes `FIRST_HALF` CL and works `>= minHalfDayMinutes` in the afternoon, `AttendanceDaily` becomes `PRESENT` (0.5 worked + 0.5 Paid Leave = `1.0` payable day in Payroll!).
3. **Insufficient Balance -> Split or Auto-LOP:** If employee has `1.0` CL left and requests `3.0` days, system blocks CL unless `autoConvertExcessToLop` is enabled (in which case `1.0 CL` + `2.0 LOP` is clearly shown).
4. **Concurrency Safety:** Balance check + incrementing `LeaveBalance.pending` runs inside `prisma.$transaction` with row-level lock (`SELECT ... FOR UPDATE`).

---

## 3. Payroll Management Engine (Indian Statutory Compliance)

> **Golden Rule:** All calculations use **integer paise** (`Math.round` / Banker's rounding at final component level). Zero floating-point drift.

### 3.1 Calendar Days & Pro-Rata Payable Days
Let `D = daysInMonth(year, month)` (handles 28, 29 in leap years like 2024/2028, 30, 31).
For an employee active in that month:
- **Mid-month Joiner:** Effective start = `max(monthStart, employee.joiningDate)`. Days before joining are **not payable** (`nonEmploymentDays`), not LOP!
- **Mid-month Exit:** Effective end = `min(monthEnd, employee.exitDate)`.
- `payableDays = activeCalendarDays - lopDays - (0.5 * halfDayUnpaidCount) - latePenaltyDays`
- `prorationRatio = payableDays / D`

**Mid-Month Salary Revision Edge Case:**
If an employee gets a raise effective `16th` of the month:
- Split the month into Segment A (`1st–15th`, old `SalaryStructure`) and Segment B (`16th–end`, new `SalaryStructure`), compute segment-wise `payableDaysA` and `payableDaysB`, and sum earned components!

### 3.2 Earnings Calculation (Paise)
- `earnedBasic = Math.round(struct.basicPaise * prorationRatio)`
- `earnedHra = Math.round(struct.hraPaise * prorationRatio)`
- `earnedConveyance = Math.round(struct.conveyancePaise * prorationRatio)`
- `earnedMedical = Math.round(struct.medicalAllowancePaise * prorationRatio)`
- `earnedSpecial = Math.round(struct.specialAllowancePaise * prorationRatio)`
- **Overtime Pay:**
  - Standard formula (Indian Factories Act 2x on Basic or Gross per company policy):
  - `hourlyRatePaise = struct.overtimeHourlyRatePaise ?? Math.round((struct.basicPaise / (D * 8)) * shift.overtimeMultiplier)`
  - `overtimePayPaise = Math.round((totalOvertimeMinutes / 60) * hourlyRatePaise)`
- `grossEarnedPaise = earnedBasic + earnedHra + earnedConveyance + earnedMedical + earnedSpecial + overtimePayPaise + incentivePaise + arrearsPaise`

### 3.3 Indian Statutory Deductions (Exact Rules & Edge Cases)

#### A. EPF (Employees' Provident Fund)
- **PF Wage Base:** `pfWage = earnedBasic + earnedSpecial` (or `earnedBasic` depending on company wage definition; configurable, default `Basic` if `Basic >= 15000`, else `min(1500000, grossExcludingHra)` per SC ruling). Let's make `pfWageBasePaise` explicit and deterministic:
  - `pfWage = min(earnedBasic, 1500000)` if `employee.isPfCappedAt15k === true`, else `earnedBasic` (₹15,000 = `1500000` paise; pro-rated ceiling or actual capped at ₹15,000 per EPFO practice).
- **Employee EPF:** `epfEmployeePaise = employee.isPfApplicable ? Math.round(pfWage * 0.12) : 0`
- **Employer Split (12% total):**
  - **EPS (8.33%):** `epsEmployerPaise = Math.round(min(pfWage, 1500000) * 0.0833)` (Note: Employees joining first time after Sep 2014 with PF wage > ₹15,000 are not eligible for EPS—add `isEpsEligible` flag!)
  - **EPF Employer Diff:** `epfEmployerPaise = Math.round(pfWage * 0.12) - epsEmployerPaise`

#### B. ESIC (Employees' State Insurance) — Including 6-Month Lock-In Edge Case!
- **Eligibility Threshold:** Monthly gross salary structure `<= ₹21,000` (`2100000` paise; ₹25,000 for PwD).
- **CRITICAL INDIAN EDGE CASE (Contribution Period Lock-In):**
  - ESIC has two 6-month contribution periods: **Apr–Sep** and **Oct–Mar**.
  - If an employee crosses ₹21,000 due to an increment or overtime in **June**, ESIC **continues** until **September 30**! Overtime alone does not exempt an employee mid-period.
  - Therefore, check eligibility against `baseMonthlyGrossExcludingOT` at the start of the contribution period (stored as `esicContributionPeriodLocked: boolean`), NOT fluctuating monthly OT!
- **Rates:**
  - `esicEmployeePaise = Math.ceil(grossEarnedPaise * 0.0075)` (0.75%, rounded up to next rupee/paise per ESIC rule!)
  - `esicEmployerPaise = Math.ceil(grossEarnedPaise * 0.0325)` (3.25%)

#### C. Professional Tax (PT) — State Slab Lookup
Driven by `employee.location.stateCode` (e.g., West Bengal `WB`, Maharashtra `MH`, Karnataka `KA`):
- Example **West Bengal (`WB`)** monthly slab table:
  - Gross `<= ₹10,000`: `₹0`
  - `₹10,001 – ₹15,000`: `₹110`
  - `₹15,001 – ₹25,000`: `₹130`
  - `₹25,001 – ₹40,000`: `₹150`
  - `> ₹40,000`: `₹200`
- Example **Maharashtra (`MH`)**: `₹200/month` (`₹300` in **February** so annual = ₹2,500!), with gender exemption below threshold.
- Handled via declarative state slab tables in `packages/shared/src/constants/ptSlabs.ts`—never hardcoded `if/else` scattered in payroll code!

#### D. TDS (Income Tax Deduction at Source)
1. Annualize remaining months' projected taxable income (`YTD earned + (currentGross * remainingFYMonths)`).
2. Apply Standard Deduction (₹75,000 New Regime / ₹50,000 Old Regime) + EPF 80C (Old Regime).
3. Compute annual tax using FY slab table + 4% Health & Education Cess + Sec 87A rebate.
4. `monthlyTds = max(0, Math.round((projectedAnnualTax - ytdTdsDeducted) / remainingFYMonths))`.
5. **Edge Case:** If `netPayBeforeTds` would drop too low, cap non-statutory recoveries (`advanceRecoveryPaise`) first so net pay never goes negative (`netPayPaise >= 0`), carrying remaining EMI forward!

### 3.4 Payroll State Machine & Immutability
```text
DRAFT ──(Run Worker)──▶ CALCULATING ──▶ REVIEW ──(HR/Admin Lock)──▶ LOCKED ──(NEFT Paid)──▶ PAID
  │                                        │
  └────────────(Re-calculate)◀─────────────┘
```
- **Attendance Freeze:** Moving `PayrollRun` to `LOCKED` sets `AttendanceDaily.isLockedForPayroll = true` for that month. Any subsequent attendance correction or leave edit for that month is **blocked** (future month must process arrears/adjustments instead).
- **Voiding:** Only `DRAFT` or `REVIEW` runs can be deleted/re-run; `LOCKED`/`PAID` runs are immutable for statutory audit compliance.

---

## 4. Recruitment, Tasks, Performance & ESS Edge Cases

1. **Recruitment -> Employee Atomic Onboarding:**
   - Converting a `HIRED` candidate (`POST /recruitment/candidates/:id/onboard`) wraps `User` creation, `SKC-YYYY-XXXX` sequential ID generation (using PostgreSQL sequence/atomic counter to prevent collisions on concurrent hires!), `Employee`, `SalaryStructure`, `LeaveBalance`, and setting `CandidateApplication.onboardedEmployeeId` inside a **single ACID transaction**.
2. **KPI Weight Validation:**
   - Assigning monthly KPIs enforces `sum(weightPercent) === 100`. Cannot submit `PerformanceEvaluation` if KPI weights are incomplete.
3. **Manager Hierarchy Cycles:**
   - Updating `employee.managerId` runs a cycle check (`A -> B -> C -> A`) and rejects self-management (`managerId === id`), preventing infinite loops when resolving team scopes!
4. **Task Reminders:**
   - BullMQ repeatable cron job runs every 30 minutes to find tasks due within `24h` (`reminderSent = false`) and sends push notification once, atomically setting `reminderSent = true`.
