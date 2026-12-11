# Sukhochaya HRMS — Security, Biometric Integration & Data Protection

## 1. Authentication, Authorization & Mobile Security

### 1.1 Zero-Trust RBAC + Attribute-Based Scoping
Role checks alone (`role === 'MANAGER'`) are insufficient—a Manager in Packaging must **not** view salaries or attendance of Sales employees!
Every repository query passes a mandatory `AccessScope` object built by Fastify middleware:
```ts
export type AccessScope =
  | { level: 'ORG' }                                   // HR_ADMIN, SUPER_ADMIN
  | { level: 'TEAM'; employeeIds: string[] }           // MANAGER (recursive CTE subordinates)
  | { level: 'SELF'; employeeId: string };             // EMPLOYEE
```
- **Recursive Manager Tree Protection:** Subordinates are resolved via PostgreSQL `WITH RECURSIVE` CTE with depth limit `<= 10` and cycle protection, cached in Redis for 5 minutes (invalidated on org-chart update).
- **Sensitive Field Redaction:** Even for `MANAGER`, `salaryStructures`, `payslips`, `aadhaarEncrypted`, `panNumber`, and `bankAccountNumber` of subordinates are stripped at the serializer layer! Only `SELF`, `HR_ADMIN`, and `SUPER_ADMIN` can read compensation & KYC fields.

### 1.2 Token & Credential Hygiene
- **Password Hashing:** `argon2id` (memoryCost `65536`, timeCost `3`, parallelism `1`).
- **Account Lockout:** 5 failed password/MPIN attempts lock login for 15 minutes + emit `AuditLog` + alert Admin.
- **Access & Refresh Tokens:**
  - Short-lived Access JWT (15 mins, signed ES256/RS256 or strong HS256).
  - Rotating Refresh Token (30 days) stored hashed (`SHA-256`) in `RefreshToken` table, bound to `X-Device-Id`.
  - **Reuse Detection:** If a previously rotated refresh token is presented again (stolen token replay), revoke **all** active refresh tokens for that user immediately and force re-login.
- **Mobile Secure Storage:** Tokens stored strictly in `expo-secure-store` (iOS Keychain / Android EncryptedSharedPreferences), **never** in `AsyncStorage` or unencrypted MMKV.
- **App Lock:** Optional/configurable biometric prompt (`expo-local-authentication`) or 4-digit MPIN before opening Payslips or Profile KYC screens.

---

## 2. Biometric Hardware Integration (`apps/biometric-agent`)

Indian manufacturing plants (eSSL, ZKTeco, Matrix, Hikvision) typically sit inside a local factory LAN behind dynamic ISP NAT without static public IPs.

### 2.1 Bridge Architecture
Instead of exposing the factory router to the internet:
1. Run a lightweight **Node.js Biometric Sync Agent** (`apps/biometric-agent`) as a Windows Service (`node-windows`) or systemd unit on the factory reception/server PC (or via Push ADMS HTTP listener).
2. **Pull/Poll Mode (eTimeTrackLite / ZKTeco TCP 4370):** Every 60 seconds, the agent queries new logs `WHERE LogDate > lastCursor` from the local biometric database/device.
3. **Signed Batch Upload:** Agent batches up to 200 punches and `POST`s to `https://api.sukhochayahrms.in/api/v1/biometric/ingest` with HMAC headers:
   - `X-Device-Code: GATE-01`
   - `X-Timestamp: <unix_ms>` (rejected if drift > 5 minutes -> replay protection)
   - `X-Signature: HMAC-SHA256(deviceSecret, timestamp + "." + rawBody)`
4. **Offline Buffering:** If factory internet goes down, the agent keeps its local SQLite cursor unchanged (or buffers payloads locally) and automatically flushes backlog upon reconnect without losing a single punch.
5. **Idempotency & Unmapped User Handling:**
   - Each punch carries `externalPunchId = "${deviceId}_${biometricUserId}_${epochMs}"`. Duplicate deliveries hit `@@unique([deviceId, externalPunchId])` and safely no-op.
   - If a newly enrolled factory worker punches on the machine before HR maps their `biometricUserId` in the app, store the event in an `UnmappedBiometricPunch` dead-letter queue and surface an alert badge in HR Cockpit (`"3 unmapped biometric IDs detected"`), so no attendance data is ever silently dropped!

---

## 3. Document Repository & Privacy (DPDP Act Readiness)

- **Private S3/R2 Bucket:** Public bucket access (`BlockPublicAcls`) is disabled.
- **Presigned Upload & Download:**
  - Client requests `POST /files/presign-upload` with `{ purpose, fileName, mimeType, sizeBytes }`.
  - Server enforces strict allowlist (`application/pdf`, `image/jpeg`, `image/png`, `<= 10 MB`) and generates a unique non-guessable S3 key: `orgs/sukhochaya/employees/<empId>/<uuid>.<ext>`.
  - Downloads use 5-minute presigned GET URLs after RBAC check.
- **PII Masking & Encryption at Rest:**
  - Full Aadhaar (if collected) is encrypted with AES-256-GCM application-level envelope encryption (`AADHAAR_ENCRYPTION_KEY`); UI & logs only ever display `XXXX-XXXX-1234`.
  - Logger (`Pino`) includes explicit `redact` paths (`req.headers.authorization`, `*.password`, `*.panNumber`, `*.bankAccountNumber`, `*.aadhaarEncrypted`).

---

## 4. Audit Logging & Tamper Visibility

Every state-changing HR, Attendance, Leave, Salary, and Payroll operation records an `AuditLog` row inside the **same database transaction**:
- Captures: `actorUserId`, `action`, `entityType`, `entityId`, `beforeJson`, `afterJson`, `ipAddress`, `userAgent`, `createdAt`.
- `AuditLog` has **no** `UPDATE` or `DELETE` endpoints in the API (append-only from application role).
- Critical events alerted to `SUPER_ADMIN` immediately:
  - `SALARY_STRUCTURE_CHANGE`
  - `PAYROLL_RUN_LOCKED` / `PAYROLL_RUN_MARKED_PAID`
  - `MANUAL_ATTENDANCE_OVERRIDE`
  - `ROLE_CHANGED`

---

## 5. Automated Backup & Disaster Recovery

| Backup Layer | Schedule | Retention | Verification |
|---|---|---|---|
| **PostgreSQL Logical Dump (`pg_dump -Fc`)** | Daily at 02:30 IST | 30 daily + 12 monthly | AES-256 encrypted + uploaded to separate S3 region/bucket |
| **WAL Point-in-Time Recovery (PITR)** | Continuous (managed PG or `wal-g`) | 7 days | Allows recovery to any 1-minute window before accidental deletion |
| **S3 Versioning** | Real-time on bucket | 90 days non-current versions | Protects Payslip PDFs & KYC documents from overwrite |
| **Monthly Restore Drill** | 1st Sunday of month | — | Automated staging script restores latest backup & verifies row counts + payroll checksums |
