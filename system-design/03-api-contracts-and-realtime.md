# Sukhochaya HRMS — REST API Contracts & Realtime Specification

**Base URL:** `https://api.sukhochayahrms.in/api/v1`  
**Content-Type:** `application/json` (File binaries go directly to S3/R2 via presigned URLs—never base64 blobs inside JSON!)  
**Timezone Convention:** All ISO-8601 timestamps in JSON are UTC (`Z`). Business calendar dates use `YYYY-MM-DD` representing `Asia/Kolkata`.

---

## 1. API Conventions & Envelopes

### Standard Success Envelope
```json
{
  "success": true,
  "data": { },
  "meta": {
    "cursor": "cm93XzUw",
    "hasMore": true,
    "total": 142
  },
  "requestId": "req_01JFK29X..."
}
```

### Standard Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_LEAVE_BALANCE",
    "message": "Available Casual Leave balance (1.5) is less than requested days (3.0).",
    "details": {
      "available": 1.5,
      "requested": 3.0,
      "sandwichDaysAdded": 1.0
    }
  },
  "requestId": "req_01JFK29X..."
}
```

### Critical Headers
- `Authorization: Bearer <access_jwt>` (15-min TTL; auto-rotated via `/auth/refresh` with 30-day rotating refresh token bound to `deviceId`)
- `Idempotency-Key: <uuid-v4>` (Mandatory on `POST /attendance/punch`, `POST /payroll/runs`, `POST /payroll/runs/:id/lock`, `POST /leaves/requests`) — Redis caches result for 24h to guarantee zero duplicate punches or double payroll runs on flaky factory mobile networks.
- `X-Device-Id: <persistent-device-uuid>`

---

## 2. RBAC Scope Matrix Legend

- `EMP`: Self-only (`employeeId === req.user.employeeId`)
- `MGR`: Self + direct/indirect reporting tree (`managerId` chain or assigned department head)
- `HR`: Full company read/write for HR operations
- `ADMIN`: Full system access including Payroll Lock/Void, Role Elevation, Biometric Devices, Backups

---

## 3. Endpoint Catalog by Module

### Module 0: Auth, Sessions & File Vault
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `POST` | `/auth/login` | Public | Phone/Email + Password login; returns access + refresh token + `mustChangePassword` flag |
| `POST` | `/auth/mpin/setup` | All | Set 4/6-digit quick mobile MPIN (hashed with Argon2id) |
| `POST` | `/auth/mpin/login` | Public (with `deviceId`) | Quick biometric/MPIN unlock bound to registered device |
| `POST` | `/auth/refresh` | Public | Rotate refresh token (reuse detection revokes entire token family!) |
| `POST` | `/auth/logout` | All | Revoke current device refresh token |
| `POST` | `/auth/change-password` | All | Change password and clear `mustChangePassword` |
| `POST` | `/files/presign-upload` | All | Request S3 presigned PUT URL (validates MIME type & max size `<= 10MB`) |
| `GET` | `/files/presign-download?key=...` | Scoped | Returns 5-min presigned GET URL only if caller owns/manages or is HR |
| `GET` | `/audit-logs` | `HR`, `ADMIN` | Filterable audit trail (`entityType`, `actorId`, date range) |

### Module 1: Dashboard
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/dashboard/hr` | `HR`, `ADMIN` | Total headcount, present/absent/leave/late counts, monthly payroll total, dept attendance %, pending approvals, upcoming events |
| `GET` | `/dashboard/manager` | `MGR` | Team headcount, today's team attendance, shift coverage gaps, pending approval counts, team task & KPI summary |
| `GET` | `/dashboard/employee` | `EMP+` | Today's shift, live punch status, monthly attendance ratio, leave balances, pending tasks, latest announcements |

### Module 2: Employee Management
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/employees` | `MGR` (team), `HR`, `ADMIN` | Cursor-paginated list with search (`name`, `employeeCode`, `phone`), filters (`departmentId`, `locationId`, `status`, `workerCategory`) |
| `POST` | `/employees` | `HR`, `ADMIN` | Atomic registration: creates `User`, auto-generates `SKC-YYYY-XXXX` ID, creates `Employee`, initializes `LeaveBalance` for current year |
| `GET` | `/employees/:id` | `EMP` (self), `MGR` (team), `HR`, `ADMIN` | Full profile (sensitive PAN/Aadhaar/Bank masked unless `HR`/`ADMIN` or self) |
| `PATCH` | `/employees/:id` | `HR`, `ADMIN` | Update job/status/statutory flags; emits `AuditLog` diff |
| `POST` | `/employees/:id/documents` | `HR`, `ADMIN` | Attach uploaded S3 document metadata |
| `PATCH` | `/employees/:id/documents/:docId/verify` | `HR`, `ADMIN` | Mark KYC document verified |
| `POST` | `/employees/:id/exit` | `HR`, `ADMIN` | Initiate resignation/termination, set `exitDate`, disable mobile login post-exit |
| `GET` | `/org/departments` & `POST` | `All` (GET), `ADMIN` (POST) | Department & Designation & Location master data |

### Module 3: Attendance Management
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `POST` | `/attendance/punch` | `EMP+` | Mobile check-in/out; validates geofence, mock-location flag, offline replay timestamp, and duplicate window |
| `POST` | `/attendance/offline-sync` | `EMP+` | Batch replay queued offline punches with `clientOfflineId` idempotency |
| `GET` | `/attendance/daily` | `EMP` (self), `MGR` (team), `HR` | Monthly/range `AttendanceDaily` records + raw punch timeline |
| `GET` | `/attendance/live-monitor` | `MGR` (team), `HR` | Today's real-time status board (`PRESENT`, `LATE`, `ABSENT`, `ON_LEAVE`, `MISSING_OUT_PUNCH`) |
| `POST` | `/attendance/manual` | `HR`, `ADMIN` | Admin manual attendance entry/override (blocked if month's payroll is `LOCKED`) |
| `POST` | `/attendance/corrections` | `EMP+` | Submit missing punch / wrong time correction request |
| `GET` | `/attendance/corrections` | `MGR` (team), `HR` | List correction requests |
| `PATCH` | `/attendance/corrections/:id/review` | `MGR`, `HR` | Approve or reject (rejection requires `rejectionReason`); approval recomputes `AttendanceDaily` |
| `POST` | `/biometric/ingest` | Device HMAC | Signed batch ingestion from on-premise Biometric Sync Agent |
| `POST` | `/biometric/heartbeat` | Device HMAC | Device health ping (`lastHeartbeat`, firmware, queue depth) |

### Module 4: Leave Management
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/leaves/balances` | `EMP` (self), `MGR` (team), `HR` | Yearly CL/SL/EL/Comp-Off balances |
| `POST` | `/leaves/preview` | `EMP+` | Dry-run calculation showing exact `totalDays`, `sandwichDays`, overlapping check, and post-approval balance |
| `POST` | `/leaves/requests` | `EMP+` | Apply for leave (checks overlaps, reserves `pending` balance transactionally) |
| `GET` | `/leaves/requests` | `EMP` (self), `MGR` (team), `HR` | Filtered leave queue |
| `PATCH` | `/leaves/requests/:id/review` | `MGR`, `HR` | Approve/Reject; updates `LeaveBalance` + marks `AttendanceDaily` as `ON_LEAVE` |
| `POST` | `/leaves/requests/:id/cancel` | `EMP` (own), `HR` | Cancel pending/future approved leave; restores balance |
| `GET` | `/holidays` & `POST` | `All` (GET), `HR` (POST) | Location-aware company holiday calendar |

### Module 5: Shift Management
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/shifts/templates` & `POST` | `All` (GET), `HR` (POST) | Manage shift templates (`Morning`, `Evening`, `Night`, grace, OT threshold) |
| `GET` | `/shifts/roster` | `EMP` (self), `MGR` (team), `HR` | Weekly/monthly roster grid (`startDate`, `endDate`, `departmentId`) |
| `POST` | `/shifts/roster/assign` | `MGR` (team), `HR` | Bulk assign or rotational pattern generator (`A -> B -> C` weekly rotation) |
| `POST` | `/shifts/swaps` & `PATCH /:id/review` | `EMP+` / `MGR, HR` | Employee shift swap request & manager approval |

### Module 6: Payroll Management
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/payroll/salary-structure/:employeeId` | `EMP` (self), `HR`, `ADMIN` | View current & historical effective-dated salary structures |
| `POST` | `/payroll/salary-structure` | `HR`, `ADMIN` | Create new salary structure / revision (auto-closes previous `effectiveTo`) |
| `POST` | `/payroll/runs` | `HR`, `ADMIN` | Create/calculate monthly `PayrollRun` (dispatches BullMQ worker, returns `jobId` & `runId`) |
| `GET` | `/payroll/runs` & `GET /payroll/runs/:id` | `HR`, `ADMIN` | View payroll run summary, warnings (missing out-punches, unapproved leaves), and payslip list |
| `PATCH` | `/payroll/runs/:id/payslips/:payslipId` | `HR`, `ADMIN` | Adjust variable incentives/arrears/other deductions while run is in `REVIEW` |
| `POST` | `/payroll/runs/:id/lock` | `ADMIN`, `HR` | Lock payroll run, freeze attendance for that month, enqueue immutable PDF payslips |
| `POST` | `/payroll/runs/:id/mark-paid` | `ADMIN`, `HR` | Record bank NEFT batch / UTR references, notify employees |
| `GET` | `/payroll/my-payslips` | `EMP+` | Employee's own locked/paid payslips + PDF download URL |
| `POST` | `/payroll/advances` | `HR`, `ADMIN` | Record salary advance & EMI schedule |

### Module 7: Performance Management
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/performance/kpi-templates` & `POST` | `MGR`, `HR` | Manage department KPI templates |
| `POST` | `/performance/kpis/assign` | `MGR`, `HR` | Assign monthly KPIs to employee (validates total weight `== 100%`) |
| `PATCH` | `/performance/kpis/:id/self-update` | `EMP+` | Employee updates achieved value & self-score |
| `POST` | `/performance/evaluations` | `MGR`, `HR` | Submit monthly evaluation, rating (`1.00–5.00`), and feedback |
| `POST` | `/performance/evaluations/:id/acknowledge` | `EMP` (self) | Employee acknowledges evaluation |
| `POST` | `/performance/recognitions` & `GET` | `MGR, HR` (POST), `All` (GET) | Award & view recognition badges |

### Module 8: Task & Work Management
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/tasks` | `EMP` (assigned), `MGR` (team/dept), `HR` | Filter by `status`, `priority`, `departmentId`, `overdue=true` |
| `POST` | `/tasks` | `MGR`, `HR`, `ADMIN` | Create & assign task with deadline |
| `PATCH` | `/tasks/:id/status` | `EMP` (assignee), `MGR`, `HR` | Update status (`IN_PROGRESS`, `IN_REVIEW`, `COMPLETED`) & `progressPct` |
| `POST` | `/tasks/:id/comments` | Scoped | Add progress note or blocker comment |

### Module 9: Recruitment Management
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/recruitment/jobs` & `POST` | `MGR` (read), `HR` (CRUD) | Job postings |
| `GET` | `/recruitment/candidates` & `POST` | `HR`, `MGR` (assigned interviewer) | Candidate database + resume upload |
| `PATCH` | `/recruitment/candidates/:id/stage` | `HR`, `MGR` (interview score) | Move stage (`APPLIED` -> `SHORTLISTED` -> `INTERVIEW_SCHEDULED` -> `OFFERED` -> `HIRED`/`REJECTED`) |
| `POST` | `/recruitment/candidates/:id/onboard` | `HR`, `ADMIN` | Atomically converts `HIRED` candidate into an active `Employee` + `User` + initial `LeaveBalance` |

### Module 10: Employee Self-Service (ESS)
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/ess/requests` & `POST` | `EMP+` | Submit & track HR helpdesk requests (Profile edit, Salary cert, Uniform, Grievance) |
| `PATCH` | `/ess/requests/:id/resolve` | `HR`, `ADMIN` | Resolve request (and if `PROFILE_UPDATE`, optionally auto-apply approved fields to `Employee`) |

### Module 11: Notifications & Communication
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `GET` | `/notifications` | `All` | Paginated personal notification feed + unread count |
| `PATCH` | `/notifications/:id/read` & `POST /read-all` | `All` | Mark notifications read |
| `POST` | `/notifications/push-token` | `All` | Register/refresh Expo/FCM device push token |
| `GET` | `/announcements` & `POST` | `All` (GET), `HR` (POST) | Company announcements, HR circulars, event reminders |
| `POST` | `/announcements/:id/acknowledge` | `All` | Record circular acknowledgement receipt |

### Module 12: Reports & Analytics
| Method | Endpoint | Roles | Purpose |
|---|---|---|---|
| `POST` | `/reports/generate` | `MGR` (team), `HR`, `ADMIN` | Enqueue async Excel (`.xlsx`) or PDF report job (`ATTENDANCE_MUSTER`, `OVERTIME`, `LEAVE`, `SALARY_REGISTER`, `PF_ECR`, `ESI_CHALLAN`, `PRODUCTIVITY`) |
| `GET` | `/reports/jobs/:id` | Scoped | Poll job status; once `COMPLETED`, returns 5-min S3 presigned download URL |
| `GET` | `/analytics/payroll-trend` | `HR`, `ADMIN` | 12-month payroll expenditure & overtime cost breakdown |

---

## 4. Realtime Event Stream (SSE / WebSocket)

For the HR Live Attendance Monitor and instant badge counts on Manager Approvals:
- **Endpoint:** `GET /api/v1/realtime/stream` (Server-Sent Events with JWT auth + automatic `Last-Event-ID` reconnect).
- **Events emitted:**
  - `attendance.punch`: `{ employeeId, name, department, status, punchTime, source }` -> Updates HR/Manager Live Monitor without polling.
  - `approval.badge_updated`: `{ pendingLeaves, pendingCorrections, pendingSwaps }` -> Updates Manager tab badge in real time.
  - `payroll.job_progress`: `{ runId, processedCount, totalCount, status }` -> Drives Payroll stepper progress bar.
