# Sukhochaya HRMS — Database Schema & Data Model

## 1. Data Engineering Standards (Zero-Bug Rules)

1. **Currency in Integer Paise (`BigInt` / `Int`)**: Never store money in `Float` or `Decimal` for intermediate JS arithmetic. All salaries, allowances, deductions, EPF, ESIC, PT, TDS, and payslip line items are stored as **integer paise** (₹1.00 = `100`). Example: ₹25,450.50 = `2545050`.
2. **Leave Balances in Tenths or Half-Day Units (`Decimal(5,2)`)**: Leave credits/debits only move in `0.5` or `1.0` (or `0.25` for monthly accrual like `1.25` EL/month) using exact `Decimal(5,2)` in PostgreSQL, never binary floats.
3. **Time & Shift-Day Separation**:
   - Exact events (`punchTime`, `createdAt`) are `TIMESTAMPTZ` (UTC).
   - Operational attendance/leave/roster dates (`attendanceDate`, `rosterDate`, `leaveDate`) are stored as PostgreSQL `DATE` (`@db.Date`) in `Asia/Kolkata` local business date—preventing UTC midnight shifts from moving a `00:15 IST` night-shift punch into the wrong date!
4. **Immutable Snapshots for Financial & Compliance Records**:
   - Once a `PayrollRun` transitions to `LOCKED` or `PAID`, `Payslip` rows store a full JSON + relational snapshot of the employee's salary structure, bank account, PAN, UAN, ESIC number, attendance summary, and component breakdown. Editing the employee's current salary later **never** alters historical payslips.
5. **Optimistic Concurrency & Row Locks**:
   - `LeaveBalance`, `PayrollRun`, and `AttendanceDaily` carry `version Int @default(1)` plus transactional `SELECT ... FOR UPDATE` inside Prisma `$transaction` to prevent double-approval or double-deduction race conditions.
6. **Soft Deletes & Referential Integrity**:
   - Core entities (`Employee`, `Department`, `JobPosting`) use `deletedAt DateTime?` rather than hard deletion, preserving payroll/tax history.

---

## 2. Domain Entity Relationship Overview

```mermaid
erDiagram
    User ||--o| Employee : "has profile"
    Department ||--o{ Employee : "contains"
    Location ||--o{ Employee : "assigned branch"
    Location ||--o{ BiometricDevice : "hosts"
    Employee ||--o{ Employee : "manager -> subordinates"
    Employee ||--o{ SalaryStructure : "effective dated"
    Employee ||--o{ AttendanceRawPunch : "generates"
    Employee ||--o{ AttendanceDaily : "summarized per shiftDate"
    ShiftTemplate ||--o{ ShiftRoster : "scheduled via"
    Employee ||--o{ ShiftRoster : "assigned shift"
    Employee ||--o{ LeaveBalance : "holds per year/type"
    Employee ||--o{ LeaveRequest : "applies"
    PayrollRun ||--o{ Payslip : "produces"
    Employee ||--o{ Payslip : "receives"
    Employee ||--o{ KpiAssignment : "evaluated on"
    Employee ||--o{ Task : "assigned"
    JobPosting ||--o{ CandidateApplication : "receives"
```

---

## 3. Complete Prisma Schema (`apps/api/prisma/schema.prisma`)

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ==========================================
// ENUMS
// ==========================================

enum Role {
  EMPLOYEE
  MANAGER
  HR_ADMIN
  SUPER_ADMIN
}

enum WorkerCategory {
  FACTORY_SHIFT
  OFFICE_FIXED
  FIELD_SALES
}

enum EmploymentStatus {
  PROBATION
  CONFIRMED
  NOTICE_PERIOD
  RESIGNED
  TERMINATED
  ABSCONDING
}

enum AttendanceStatus {
  PRESENT
  LATE
  HALF_DAY
  ABSENT
  ON_LEAVE
  HOLIDAY
  WEEKLY_OFF
  MISSING_OUT_PUNCH
}

enum PunchSource {
  MOBILE_GPS
  BIOMETRIC_DEVICE
  ADMIN_MANUAL
  CORRECTION_APPROVED
}

enum ApprovalStatus {
  PENDING
  APPROVED
  REJECTED
  CANCELLED
}

enum LeaveCode {
  CL // Casual Leave
  SL // Sick Leave
  EL // Earned / Privilege Leave
  COMP_OFF
  LOP // Loss of Pay (unpaid)
}

enum PayrollRunStatus {
  DRAFT
  CALCULATING
  REVIEW
  LOCKED
  PAID
  VOID
}

enum TaskPriority {
  LOW
  MEDIUM
  HIGH
  URGENT
}

enum TaskStatus {
  TODO
  IN_PROGRESS
  IN_REVIEW
  COMPLETED
  CANCELLED
}

enum CandidateStage {
  APPLIED
  SCREENING
  SHORTLISTED
  INTERVIEW_SCHEDULED
  INTERVIEWED
  OFFERED
  HIRED
  REJECTED
  WITHDRAWN
}

// ==========================================
// 0. CORE AUTH, ORG, DOCUMENTS & AUDIT
// ==========================================

model User {
  id                  String    @id @default(cuid())
  email               String?   @unique
  phone               String    @unique
  passwordHash        String
  pinHash             String?   // 4-6 digit quick mobile MPIN
  role                Role      @default(EMPLOYEE)
  isActive            Boolean   @default(true)
  mustChangePassword  Boolean   @default(true)
  failedLoginAttempts Int       @default(0)
  lockedUntil         DateTime?
  lastLoginAt         DateTime?
  createdAt           DateTime  @default(now())
  updatedAt           DateTime  @updatedAt

  employee       Employee?
  refreshTokens  RefreshToken[]
  deviceTokens   DevicePushToken[]
  auditLogs      AuditLog[]
  notifications  Notification[]
}

model RefreshToken {
  id          String    @id @default(cuid())
  userId      String
  tokenHash   String    @unique
  deviceId    String
  deviceName  String?
  expiresAt   DateTime
  revokedAt   DateTime?
  replacedBy  String?
  createdAt   DateTime  @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, revokedAt])
}

model DevicePushToken {
  id        String   @id @default(cuid())
  userId    String
  expoToken String   @unique
  platform  String   // android | ios
  deviceId  String
  updatedAt DateTime @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model Location {
  id             String   @id @default(cuid())
  name           String   // e.g., "Sukhochaya Plant 1 - Howrah", "Head Office"
  code           String   @unique
  address        String
  latitude       Decimal  @db.Decimal(10, 7)
  longitude      Decimal  @db.Decimal(10, 7)
  geofenceRadius Int      @default(150) // meters
  stateCode      String   // e.g., "WB", "MH", "KA" for Professional Tax rules
  isActive       Boolean  @default(true)
  createdAt      DateTime @default(now())

  employees        Employee[]
  biometricDevices BiometricDevice[]
  holidays         Holiday[]
}

model Department {
  id        String   @id @default(cuid())
  name      String   @unique
  code      String   @unique
  headId    String?
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())

  employees Employee[]
  tasks     Task[]
  jobs      JobPosting[]
}

model Designation {
  id        String   @id @default(cuid())
  title     String   @unique
  level     Int      @default(1)
  createdAt DateTime @default(now())

  employees Employee[]
  jobs      JobPosting[]
}

// ==========================================
// 2. EMPLOYEE MANAGEMENT
// ==========================================

model Employee {
  id                 String           @id @default(cuid())
  employeeCode       String           @unique // e.g. SKC-2026-0001
  biometricUserId    String?          @unique // ID mapped inside eSSL/ZKTeco machine
  userId             String           @unique
  firstName          String
  lastName           String
  dateOfBirth        DateTime?        @db.Date
  gender             String?
  bloodGroup         String?
  maritalStatus      String?
  personalEmail      String?
  currentAddress     String?
  permanentAddress   String?
  departmentId       String
  designationId      String
  locationId         String
  managerId          String?
  workerCategory     WorkerCategory   @default(FACTORY_SHIFT)
  employmentStatus   EmploymentStatus @default(PROBATION)
  joiningDate        DateTime         @db.Date
  confirmationDate   DateTime?        @db.Date
  exitDate           DateTime?        @db.Date

  // Statutory & Bank Info (sensitive fields encrypted/masked in API responses)
  panNumber          String?
  aadhaarLast4       String?          // Full Aadhaar stored encrypted if legally required; mask in UI
  aadhaarEncrypted   String?
  uanNumber          String?          // EPF UAN
  esicNumber         String?
  bankAccountName    String?
  bankAccountNumber  String?
  bankIfsc           String?
  bankName           String?

  // Emergency Contact
  emergencyName      String?
  emergencyRelation  String?
  emergencyPhone     String?

  // Policy Flags
  isPfApplicable     Boolean          @default(true)
  isPfCappedAt15k    Boolean          @default(true)
  isEsicApplicable   Boolean          @default(true)
  isPtApplicable     Boolean          @default(true)
  taxRegime          String           @default("NEW") // NEW | OLD
  isOvertimeEligible Boolean          @default(true)
  allowMobilePunch   Boolean          @default(true)
  requireSelfiePunch Boolean          @default(false)

  profilePhotoKey    String?
  deletedAt          DateTime?
  createdAt          DateTime         @default(now())
  updatedAt          DateTime         @updatedAt

  user               User             @relation(fields: [userId], references: [id])
  department         Department       @relation(fields: [departmentId], references: [id])
  designation        Designation      @relation(fields: [designationId], references: [id])
  location           Location         @relation(fields: [locationId], references: [id])
  manager            Employee?        @relation("ManagerSubordinates", fields: [managerId], references: [id])
  subordinates       Employee[]       @relation("ManagerSubordinates")

  documents          EmployeeDocument[]
  salaryStructures   SalaryStructure[]
  rawPunches         AttendanceRawPunch[]
  dailyAttendance    AttendanceDaily[]
  attendanceRequests AttendanceCorrection[]
  shiftRosters       ShiftRoster[]
  leaveBalances      LeaveBalance[]
  leaveRequests      LeaveRequest[]
  payslips           Payslip[]
  kpiAssignments     KpiAssignment[]
  evaluations        PerformanceEvaluation[]
  recognitions       EmployeeRecognition[]
  assignedTasks      Task[]           @relation("TaskAssignee")
  createdTasks       Task[]           @relation("TaskCreator")
  essRequests        EssRequest[]

  @@index([departmentId, employmentStatus])
  @@index([managerId])
  @@index([locationId])
}

model EmployeeDocument {
  id           String    @id @default(cuid())
  employeeId   String
  docType      String    // AADHAAR | PAN | PHOTO | OFFER_LETTER | EXPERIENCE | EDUCATION | BANK_PASSBOOK
  fileName     String
  storageKey   String    // S3 private object key
  mimeType     String
  sizeBytes    Int
  isVerified   Boolean   @default(false)
  verifiedById String?
  verifiedAt   DateTime?
  uploadedAt   DateTime  @default(now())

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)

  @@index([employeeId, docType])
}

// ==========================================
// 5. SHIFT MANAGEMENT
// ==========================================

model ShiftTemplate {
  id                    String   @id @default(cuid())
  name                  String   @unique // "General", "Morning A", "Evening B", "Night C"
  code                  String   @unique
  startTime             String   // "08:30" (24h HH:mm IST)
  endTime               String   // "17:30" (if < startTime, e.g. "22:00"->"06:00", it is cross-midnight!)
  isCrossMidnight       Boolean  @default(false)
  graceLateMinutes      Int      @default(15)
  graceEarlyMinutes     Int      @default(10)
  minFullDayMinutes     Int      @default(450) // 7.5 hrs net
  minHalfDayMinutes     Int      @default(240) // 4.0 hrs net
  breakMinutes          Int      @default(30)
  overtimeThresholdMins Int      @default(480) // OT starts after 8h
  overtimeMultiplier    Decimal  @default(2.00) @db.Decimal(3, 2) // Indian Factories Act 2x
  isActive              Boolean  @default(true)
  createdAt             DateTime @default(now())

  rosters     ShiftRoster[]
  attendances AttendanceDaily[]
}

model ShiftRoster {
  id              String   @id @default(cuid())
  employeeId      String
  shiftTemplateId String?  // Null when isWeeklyOff = true
  rosterDate      DateTime @db.Date
  isWeeklyOff     Boolean  @default(false)
  assignedById    String
  notes           String?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  employee      Employee       @relation(fields: [employeeId], references: [id], onDelete: Cascade)
  shiftTemplate ShiftTemplate? @relation(fields: [shiftTemplateId], references: [id])

  @@unique([employeeId, rosterDate])
  @@index([rosterDate, shiftTemplateId])
}

model ShiftSwapRequest {
  id               String         @id @default(cuid())
  requesterId      String
  targetEmployeeId String
  rosterDate       DateTime       @db.Date
  reason           String
  status           ApprovalStatus @default(PENDING)
  reviewerId       String?
  reviewedAt       DateTime?
  createdAt        DateTime       @default(now())
}

// ==========================================
// 3. ATTENDANCE & BIOMETRIC INTEGRATION
// ==========================================

model BiometricDevice {
  id             String    @id @default(cuid())
  deviceCode     String    @unique
  name           String    // "Main Gate eSSL X990"
  locationId     String
  ipAddress      String?
  apiSecretHash  String
  lastHeartbeat  DateTime?
  lastSyncCursor String?
  isActive       Boolean   @default(true)
  createdAt      DateTime  @default(now())

  location Location             @relation(fields: [locationId], references: [id])
  punches  AttendanceRawPunch[]
}

model AttendanceRawPunch {
  id                String      @id @default(cuid())
  employeeId        String
  punchTime         DateTime    @db.Timestamptz(3)
  source            PunchSource
  deviceId          String?
  externalPunchId   String?     // For biometric idempotency
  clientOfflineId   String?     // For mobile offline queue idempotency
  latitude          Decimal?    @db.Decimal(10, 7)
  longitude         Decimal?    @db.Decimal(10, 7)
  gpsAccuracyMeters Int?
  isWithinGeofence  Boolean?
  isMockLocation    Boolean     @default(false)
  selfiePhotoKey    String?
  isIgnoredDuplicate Boolean    @default(false) // True if within 120s of prior punch
  createdAt         DateTime    @default(now())

  employee Employee         @relation(fields: [employeeId], references: [id], onDelete: Cascade)
  device   BiometricDevice? @relation(fields: [deviceId], references: [id])

  @@unique([deviceId, externalPunchId])
  @@unique([employeeId, clientOfflineId])
  @@index([employeeId, punchTime])
}

model AttendanceDaily {
  id                 String           @id @default(cuid())
  employeeId         String
  attendanceDate     DateTime         @db.Date // Shift business date in IST
  shiftTemplateId    String?
  status             AttendanceStatus
  firstIn            DateTime?        @db.Timestamptz(3)
  lastOut            DateTime?        @db.Timestamptz(3)
  grossWorkedMinutes Int              @default(0)
  netWorkedMinutes   Int              @default(0)
  lateByMinutes      Int              @default(0)
  earlyExitMinutes   Int              @default(0)
  overtimeMinutes    Int              @default(0)
  isRegularized      Boolean          @default(false)
  isLockedForPayroll Boolean          @default(false)
  remarks            String?
  version            Int              @default(1)
  updatedAt          DateTime         @updatedAt

  employee      Employee       @relation(fields: [employeeId], references: [id], onDelete: Cascade)
  shiftTemplate ShiftTemplate? @relation(fields: [shiftTemplateId], references: [id])

  @@unique([employeeId, attendanceDate])
  @@index([attendanceDate, status])
}

model AttendanceCorrection {
  id              String         @id @default(cuid())
  employeeId      String
  attendanceDate  DateTime       @db.Date
  requestedIn     DateTime?      @db.Timestamptz(3)
  requestedOut    DateTime?      @db.Timestamptz(3)
  reason          String
  status          ApprovalStatus @default(PENDING)
  approverId      String?
  rejectionReason String?
  reviewedAt      DateTime?
  createdAt       DateTime       @default(now())

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)

  @@index([employeeId, status])
}

// ==========================================
// 4. LEAVE MANAGEMENT
// ==========================================

model LeavePolicy {
  id                 String    @id @default(cuid())
  code               LeaveCode @unique
  name               String
  annualQuota        Decimal   @db.Decimal(5, 2)
  accrualMode        String    // ANNUAL_FRONTLOAD | MONTHLY_PRORATA
  maxCarryForward    Decimal   @default(0) @db.Decimal(5, 2)
  allowHalfDay       Boolean   @default(true)
  applySandwichRule  Boolean   @default(false)
  allowNegative      Boolean   @default(false)
  minNoticeDays      Int       @default(0)
  requireDocAfterDays Int?     // e.g., Sick Leave > 2 days requires medical note
  isActive           Boolean   @default(true)
}

model LeaveBalance {
  id           String    @id @default(cuid())
  employeeId   String
  year         Int
  leaveCode    LeaveCode
  opening      Decimal   @default(0) @db.Decimal(5, 2)
  accrued      Decimal   @default(0) @db.Decimal(5, 2)
  used         Decimal   @default(0) @db.Decimal(5, 2)
  pending      Decimal   @default(0) @db.Decimal(5, 2)
  lapsed       Decimal   @default(0) @db.Decimal(5, 2)
  version      Int       @default(1)
  updatedAt    DateTime  @updatedAt

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)

  @@unique([employeeId, year, leaveCode])
}

model LeaveRequest {
  id               String         @id @default(cuid())
  employeeId       String
  leaveCode        LeaveCode
  startDate        DateTime       @db.Date
  endDate          DateTime       @db.Date
  isStartHalfDay   Boolean        @default(false)
  isEndHalfDay     Boolean        @default(false)
  totalDays        Decimal        @db.Decimal(5, 2) // Includes sandwich days if applicable
  sandwichDays     Decimal        @default(0) @db.Decimal(5, 2)
  reason           String
  attachmentKey    String?
  status           ApprovalStatus @default(PENDING)
  approverId       String?
  rejectionReason  String?
  reviewedAt       DateTime?
  cancelledAt      DateTime?
  createdAt        DateTime       @default(now())

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)

  @@index([employeeId, startDate, endDate])
  @@index([status])
}

model Holiday {
  id         String   @id @default(cuid())
  name       String
  date       DateTime @db.Date
  locationId String?  // Null = Company-wide national holiday
  isOptional Boolean  @default(false)
  year       Int

  location Location? @relation(fields: [locationId], references: [id])

  @@unique([date, locationId])
  @@index([year])
}

// ==========================================
// 6. PAYROLL MANAGEMENT (INTEGER PAISE!)
// ==========================================

model SalaryStructure {
  id                     String    @id @default(cuid())
  employeeId             String
  effectiveFrom          DateTime  @db.Date
  effectiveTo            DateTime? @db.Date
  monthlyCtcPaise        Int
  basicPaise             Int
  hraPaise               Int
  conveyancePaise        Int       @default(0)
  medicalAllowancePaise  Int       @default(0)
  specialAllowancePaise  Int       @default(0)
  fixedIncentivePaise    Int       @default(0)
  overtimeHourlyRatePaise Int?     // If null, computed dynamically from Basic/Gross per policy
  createdById            String
  createdAt              DateTime  @default(now())

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)

  @@index([employeeId, effectiveFrom])
}

model PayrollRun {
  id                   String           @id @default(cuid())
  year                 Int
  month                Int              // 1..12
  status               PayrollRunStatus @default(DRAFT)
  totalEmployees       Int              @default(0)
  totalGrossPaise      BigInt           @default(0)
  totalDeductionsPaise BigInt           @default(0)
  totalNetPayPaise     BigInt           @default(0)
  totalEmployerPfPaise BigInt           @default(0)
  totalEmployerEsiPaise BigInt          @default(0)
  initiatedById        String
  lockedById           String?
  lockedAt             DateTime?
  paidAt               DateTime?
  version              Int              @default(1)
  createdAt            DateTime         @default(now())
  updatedAt            DateTime         @updatedAt

  payslips Payslip[]

  @@unique([year, month])
}

model Payslip {
  id                    String   @id @default(cuid())
  payrollRunId          String
  employeeId            String
  year                  Int
  month                 Int

  // Attendance Snapshot
  calendarDays          Int
  payableDays           Decimal  @db.Decimal(5, 2)
  presentDays           Decimal  @db.Decimal(5, 2)
  paidLeaveDays         Decimal  @db.Decimal(5, 2)
  lopDays               Decimal  @db.Decimal(5, 2)
  overtimeHours         Decimal  @db.Decimal(6, 2)

  // Earnings (Paise)
  basicPaise            Int
  hraPaise              Int
  conveyancePaise       Int
  medicalPaise          Int
  specialAllowancePaise Int
  overtimePayPaise      Int
  incentivePaise        Int
  arrearsPaise          Int      @default(0)
  grossEarnedPaise      Int

  // Employee Deductions (Paise)
  epfEmployeePaise      Int
  esicEmployeePaise     Int
  profTaxPaise          Int
  tdsPaise              Int
  advanceRecoveryPaise  Int      @default(0)
  otherDeductionsPaise  Int      @default(0)
  totalDeductionsPaise  Int

  // Employer Statutory Contributions (Paise - for CTC & Registers)
  epfEmployerPaise      Int
  epsEmployerPaise      Int
  esicEmployerPaise     Int

  netPayPaise           Int
  paymentStatus         String   @default("PENDING") // PENDING | PAID | HOLD
  paymentReference      String?  // NEFT / UTR number
  paidDate              DateTime? @db.Date
  pdfStorageKey         String?
  snapshotJson          Json     // Immutable copy of employee name, code, dept, PAN, UAN, bank
  createdAt             DateTime @default(now())

  payrollRun PayrollRun @relation(fields: [payrollRunId], references: [id], onDelete: Cascade)
  employee   Employee   @relation(fields: [employeeId], references: [id])

  @@unique([payrollRunId, employeeId])
  @@unique([employeeId, year, month])
}

model SalaryAdvance {
  id                  String   @id @default(cuid())
  employeeId          String
  amountPaise         Int
  monthlyEmiPaise     Int
  remainingPaise      Int
  reason              String
  approvedById        String
  isSettled           Boolean  @default(false)
  createdAt           DateTime @default(now())
}

// ==========================================
// 7. PERFORMANCE & 8. TASKS
// ==========================================

model KpiTemplate {
  id           String   @id @default(cuid())
  title        String
  description  String
  departmentId String?
  defaultWeight Int     // Percentage (1..100)
  metricUnit   String   // "%", "units/hr", "score/5"
  targetValue  Decimal  @db.Decimal(10, 2)
  isActive     Boolean  @default(true)
}

model KpiAssignment {
  id            String   @id @default(cuid())
  employeeId    String
  cycleYear     Int
  cycleMonth    Int      // 1..12 (0 for annual)
  title         String
  weightPercent Int
  targetValue   Decimal  @db.Decimal(10, 2)
  achievedValue Decimal? @db.Decimal(10, 2)
  selfScore     Decimal? @db.Decimal(4, 2)
  managerScore  Decimal? @db.Decimal(4, 2)

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)

  @@index([employeeId, cycleYear, cycleMonth])
}

model PerformanceEvaluation {
  id             String   @id @default(cuid())
  employeeId     String
  evaluatorId    String
  cycleYear      Int
  cycleMonth     Int
  overallRating  Decimal  @db.Decimal(3, 2) // 1.00 .. 5.00
  taskScore      Decimal? @db.Decimal(5, 2)
  attendanceScore Decimal? @db.Decimal(5, 2)
  feedback       String
  status         String   @default("DRAFT") // DRAFT | SUBMITTED | ACKNOWLEDGED
  acknowledgedAt DateTime?
  createdAt      DateTime @default(now())

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)

  @@unique([employeeId, cycleYear, cycleMonth])
}

model EmployeeRecognition {
  id          String   @id @default(cuid())
  employeeId  String
  awardedById String
  badgeTitle  String   // "Zero-Late Champion", "Safety Star", "Top Output"
  note        String
  month       Int
  year        Int
  createdAt   DateTime @default(now())

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)
}

model Task {
  id            String       @id @default(cuid())
  title         String
  description   String?
  departmentId  String?
  assigneeId    String
  createdById   String
  priority      TaskPriority @default(MEDIUM)
  status        TaskStatus   @default(TODO)
  dueDate       DateTime
  completedAt   DateTime?
  progressPct   Int          @default(0)
  reminderSent  Boolean      @default(false)
  createdAt     DateTime     @default(now())
  updatedAt     DateTime     @updatedAt

  assignee   Employee    @relation("TaskAssignee", fields: [assigneeId], references: [id])
  createdBy  Employee    @relation("TaskCreator", fields: [createdById], references: [id])
  department Department? @relation(fields: [departmentId], references: [id])
  comments   TaskComment[]

  @@index([assigneeId, status, dueDate])
  @@index([departmentId, status])
}

model TaskComment {
  id        String   @id @default(cuid())
  taskId    String
  authorId  String
  body      String
  createdAt DateTime @default(now())

  task Task @relation(fields: [taskId], references: [id], onDelete: Cascade)
}

// ==========================================
// 9. RECRUITMENT & 10. ESS & 11. NOTIFICATIONS
// ==========================================

model JobPosting {
  id            String   @id @default(cuid())
  title         String
  departmentId  String
  designationId String
  locationId    String
  openingsCount Int      @default(1)
  salaryMinPaise Int?
  salaryMaxPaise Int?
  description   String
  status        String   @default("OPEN") // OPEN | PAUSED | CLOSED
  createdById   String
  createdAt     DateTime @default(now())

  department   Department             @relation(fields: [departmentId], references: [id])
  designation  Designation            @relation(fields: [designationId], references: [id])
  applications CandidateApplication[]
}

model CandidateApplication {
  id                  String         @id @default(cuid())
  jobPostingId        String
  fullName            String
  phone               String
  email               String?
  resumeStorageKey    String
  experienceYears     Decimal?       @db.Decimal(4, 1)
  expectedSalaryPaise Int?
  stage               CandidateStage @default(APPLIED)
  interviewAt         DateTime?
  interviewerId       String?
  evaluationScore     Decimal?       @db.Decimal(3, 2)
  evaluationNotes     String?
  onboardedEmployeeId String?        @unique
  createdAt           DateTime       @default(now())
  updatedAt           DateTime       @updatedAt

  jobPosting JobPosting @relation(fields: [jobPostingId], references: [id])

  @@index([jobPostingId, stage])
}

model EssRequest {
  id           String   @id @default(cuid())
  employeeId   String
  category     String   // PROFILE_UPDATE | SALARY_CERT | ADVANCE | UNIFORM | GRIEVANCE
  subject      String
  payloadJson  Json?    // e.g. requested phone/address/bank changes
  status       String   @default("OPEN") // OPEN | IN_PROGRESS | RESOLVED | REJECTED
  resolvedById String?
  resolutionNote String?
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  employee Employee @relation(fields: [employeeId], references: [id], onDelete: Cascade)
}

model Announcement {
  id               String   @id @default(cuid())
  title            String
  body             String
  category         String   // ANNOUNCEMENT | HR_CIRCULAR | EVENT | HOLIDAY
  departmentId     String?  // Null = All Company
  requireAck       Boolean  @default(false)
  attachmentKey    String?
  publishedById    String
  publishedAt      DateTime @default(now())
  expiresAt        DateTime?

  acknowledgements AnnouncementAck[]
}

model AnnouncementAck {
  id             String   @id @default(cuid())
  announcementId String
  employeeId     String
  acknowledgedAt DateTime @default(now())

  announcement Announcement @relation(fields: [announcementId], references: [id], onDelete: Cascade)

  @@unique([announcementId, employeeId])
}

model Notification {
  id        String   @id @default(cuid())
  userId    String
  type      String   // ATTENDANCE | LEAVE | PAYROLL | TASK | CIRCULAR | SYSTEM
  title     String
  body      String
  deepLink  String?  // e.g. "/modules/leave/req_123"
  isRead    Boolean  @default(false)
  createdAt DateTime @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, isRead, createdAt(sort: Desc)])
}

model AuditLog {
  id         String   @id @default(cuid())
  actorUserId String?
  action     String   // e.g. "PAYROLL_LOCK", "SALARY_UPDATE", "MANUAL_ATTENDANCE"
  entityType String
  entityId   String
  beforeJson Json?
  afterJson  Json?
  ipAddress  String?
  userAgent  String?
  createdAt  DateTime @default(now())

  actor User? @relation(fields: [actorUserId], references: [id])

  @@index([entityType, entityId])
  @@index([actorUserId, createdAt(sort: Desc)])
}

model ReportJob {
  id           String    @id @default(cuid())
  requestedById String
  reportType   String    // ATTENDANCE_MUSTER | OVERTIME | SALARY_REGISTER | PF_ECR | ESI_CHALLAN | PRODUCTIVITY
  format       String    // XLSX | PDF
  filtersJson  Json
  status       String    @default("QUEUED") // QUEUED | PROCESSING | COMPLETED | FAILED
  storageKey   String?
  errorMessage String?
  createdAt    DateTime  @default(now())
  completedAt  DateTime?
}
```
