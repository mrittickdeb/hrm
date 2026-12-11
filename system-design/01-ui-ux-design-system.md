# Sukhochaya HRMS — Bespoke Mobile UI/UX Design System

## 1. Anti-"AI-Slop" Visual Philosophy

Generic AI-generated mobile UIs fail real industrial clients because they rely on neon purple/blue gradients, blurry glassmorphism cards, decorative sparkle icons, bloated drop shadows, and inconsistent spacing. In a real trading & manufacturing firm like **Sukhochaya Trading Pvt. Ltd.**, the app will be used by:
- **Factory & Warehouse Workers** on mid-range Android devices in bright sunlight or dim warehouse floors, needing big, unmistakable touch targets and clear status pills.
- **Floor Managers** approving 15 leave/correction requests in 60 seconds between shifts.
- **HR & Payroll Admins** auditing rupees, paise, PF/ESI deductions, and late marks with spreadsheet-level clarity on a phone screen.

### The Aesthetic: **"Tactile Ledger"**
Inspired by precision Swiss accounting ledgers, physical timecards, and modern Indian industrial craftsmanship:
- **Warm Paper Surfaces, Not Sterile White**: A warm alabaster canvas (`#F6F5F0`) with crisp card sheets (`#FFFFFF`) separated by subtle 1px hairline borders (`#E4E1D8`) instead of heavy shadows.
- **Authoritative Botanical & Slate Ink**: Deep charcoal ink (`#15181E`) paired with **Sukhochaya Deep Teal-Emerald** (`#0F5132` / `#14532D`) as the primary action color—trustworthy, financial, calm, and high-contrast outdoors.
- **Tabular Numerals Everywhere**: Every rupee amount (`₹24,850.00`), punch time (`09:04 AM`), leave balance (`04.5`), and Employee ID (`SKC-2026-0142`) uses `fontVariant: ['tabular-nums']` so columns align vertically like a true ledger.
- **Zero Decorative Fluff**: No floating 3D blobs, no unnecessary gradients, no fake charts with smooth spline curves hiding discrete daily data.

---

## 2. Color Palette & Semantic Tokens

```ts
// apps/mobile/src/theme/tokens.ts
export const LightColors = {
  // Surfaces
  canvas: '#F6F5F0',          // App background (warm stone paper)
  surface: '#FFFFFF',         // Primary cards, bottom sheets, rows
  surfaceSubtle: '#EFECE4',   // Nested wells, search inputs, table headers
  surfaceElevated: '#FFFFFF', // Modals / popovers

  // Borders & Dividers
  border: '#E4E1D8',          // Standard 1px hairline card border
  borderStrong: '#CFCAC0',    // Focused inputs, active segmented tabs
  divider: '#ECEAE2',         // Row separators inside lists

  // Ink / Typography
  inkPrimary: '#15181E',      // Headings, primary values, body text
  inkSecondary: '#525866',    // Labels, subtitles, timestamps
  inkMuted: '#868C98',        // Placeholders, disabled captions
  inkInverse: '#FFFFFF',      // Text on primary/dark fills

  // Brand & Primary Actions
  brandPrimary: '#0F5132',    // Deep Forest Emerald (primary buttons, active tabs)
  brandPressed: '#0A3622',    // Pressed state
  brandSoft: '#E7F3EC',       // Soft tint for selected chips / active status bg
  brandAccent: '#B45309',     // Burnished Ochre (overtime, highlights, SKC emblem)

  // Semantic Status (WCAG AA compliant on light surfaces)
  presentBg: '#E7F3EC',
  presentInk: '#0F5132',
  lateBg: '#FEF3C7',
  lateInk: '#92400E',
  absentBg: '#FEE2E2',
  absentInk: '#991B1B',
  leaveBg: '#E0F2FE',
  leaveInk: '#075985',
  neutralBg: '#EDEBE4',
  neutralInk: '#3F4450',
} as const;

// High-contrast Dark Mode (optional toggle for night-shift workers)
export const DarkColors = {
  canvas: '#101214',
  surface: '#181B20',
  surfaceSubtle: '#22262D',
  surfaceElevated: '#1F2329',
  border: '#2C313A',
  borderStrong: '#3F4652',
  divider: '#252930',
  inkPrimary: '#F3F4F6',
  inkSecondary: '#A1A7B3',
  inkMuted: '#6B7280',
  inkInverse: '#101214',
  brandPrimary: '#34D399',
  brandPressed: '#10B981',
  brandSoft: '#064E3B',
  brandAccent: '#F59E0B',
  presentBg: '#064E3B',
  presentInk: '#6EE7B7',
  lateBg: '#451A03',
  lateInk: '#FCD34D',
  absentBg: '#450A0A',
  absentInk: '#FCA5A5',
  leaveBg: '#0C4A6E',
  leaveInk: '#7DD3FC',
  neutralBg: '#272B33',
  neutralInk: '#D1D5DB',
} as const;
```

---

## 3. Typography & Spacing Scale

### Font Pairing
- **UI & Headings**: `Plus Jakarta Sans` (Weights: 500 Medium, 600 SemiBold, 700 Bold) — geometric clarity with human warmth.
- **Data / IDs / Timestamps / Currency**: `JetBrains Mono` (or `Plus Jakarta Sans` with `tabular-nums`) for punch timestamps (`08:58:14`), Employee IDs (`SKC-2026-0041`), and payslip codes.

| Token | Size / LineHeight | Weight | Usage |
|---|---|---|---|
| `display` | 28 / 34 | 700 | Net Pay figure on Payslip, Check-in Clock |
| `h1` | 22 / 28 | 700 | Screen Header Title |
| `h2` | 18 / 24 | 600 | Section Title, Modal Title |
| `h3` | 15 / 20 | 600 | Card Header, Employee Name in List |
| `body` | 14 / 20 | 500 | Standard copy, form labels, descriptions |
| `caption` | 12 / 16 | 500 | Metadata, department tag, timestamps |
| `micro` | 11 / 14 | 600 (Upper) | Section overlines (`TODAY'S SHIFT`, `EARNINGS`) |

### Spacing & Radius Grid (4px Base)
- Screen horizontal padding: `16px`
- Card internal padding: `16px` (compact ledger rows: `12px`)
- Gap between cards: `12px`
- Corner Radius:
  - Cards & Containers: `12px` (sharp, structured, never bubbly `24px` everywhere)
  - Inputs & Buttons: `10px`
  - Status Pills / Badges: `6px` (subtle rounded rectangle, not huge full pills—reads cleaner in dense lists)
  - Bottom Sheets: `20px` top corners

---

## 4. Role-Adaptive Navigation Architecture

One React Native app serves all roles without overwhelming an Employee with HR Payroll Run controls or burying a Manager's pending approvals.

### Bottom Tab Bars (Max 4–5 Tabs)

| Role | Tab 1 | Tab 2 | Tab 3 | Tab 4 | Tab 5 |
|---|---|---|---|---|---|
| **Employee** | **Home** (ESS + Shift + Punch) | **Attendance** (Calendar + Logs + Corrections) | **Work** (Tasks + KPIs + Leave) | **Pay** (Payslips + Salary + Tax) | **More** (Profile, Docs, Helpdesk, Notices) |
| **Manager** | **Overview** (Team Pulse + My Punch) | **Team** (Live Roster + Shifts + Attendance) | **Approvals** (Leave + Corrections + Swaps badge) | **Tasks & KPI** (Assign, Track, Rate) | **Me (ESS)** (Personal Leave, Payslips, Profile) |
| **HR / Admin** | **Cockpit** (12-metric Org Dashboard) | **People** (Employees + Recruitment + Docs) | **Time** (Attendance + Shifts + Leave) | **Payroll** (Run, PF/ESI, Payslips) | **Suite** (Performance, Tasks, Reports, Notices, Settings) |

> **UX Rule for Multi-Role Users:** A Manager or HR Admin is *also* an employee who checks in and downloads their own payslip. Instead of forcing two accounts, HR/Manager tabs include a clean **"My ESS"** segmented shortcut or dedicated tab (`Me`), and a top-header role pill (`Viewing as: HR Admin ▾`) lets dual-role users switch context cleanly.

---

## 5. Bespoke Core Components (Design Specs)

### A. `TimecardPunchPad` (Hero Attendance Control)
Never a tiny text button. Built for one-handed thumb use on the factory gate:
- **Top Strip**: Shift name (`Morning Shift · 08:30 – 17:30`), Live IST ticking clock (`08:29:42 AM`), and Geofence Status dot (`Inside Factory Gate A · 18m accuracy` or `Off-site · Will flag for Manager`).
- **Primary Control**: **Slide-to-Check-In** (or Hold-for-1s tactile button with haptic feedback via `expo-haptics`) so workers never accidentally check out in their pocket!
- **Biometric / Selfie Gate**: If policy requires selfie or device biometrics, opens a fast front-camera frame with liveness blink/capture (no heavy ML lag) or system fingerprint prompt.
- **Offline Badge**: If network drops in a basement/godown, shows amber banner `"Saved Offline · Will auto-sync when online"` with queued punch timestamp.

### B. `LedgerKpiStrip` (Horizontal Metric Strip)
- Clean white card with 1px `#E4E1D8` border, vertical 1px dividers between 2–3 metrics (e.g., `Present: 142 | Late: 9 | On Leave: 6 | Absent: 4`).
- Tapping any cell filters the list directly below it (interactive, not static decoration).

### C. `PayslipLedgerSheet` (Indian Statutory Payslip View)
- Styled like a crisp printed corporate salary slip:
  - Header: **Sukhochaya Trading Pvt. Ltd.** · Month/Year · Pay Period · Paid Days / LOP Days.
  - Two clean bordered ledger blocks: **Earnings** (Basic, HRA, Conveyance, Special Allowance, Overtime, Incentives) and **Deductions** (EPF 12%, ESIC 0.75%, Prof. Tax, TDS, LOP / Advance).
  - Highlighted **Net Payable** row with amount in figures + words (e.g. `Rupees Twenty-Four Thousand Eight Hundred Fifty Only`).
  - Sticky bottom bar: `Download Official PDF` + `Share`.

### D. `ApprovalActionCard` (Manager / HR Queue)
- Shows Employee Avatar/Initials, ID, Dept, Request Type (`CL · 2 Days`), exact dates (`14–15 Dec`), **Impact Warning** (`2 other operators on leave in Packaging Dept` — prevents accidental understaffing!), and Leave Balance (`CL Bal: 4.0 -> 2.0`).
- Two high-contrast buttons: `Reject` (opens mandatory short reason picker/input) and `Approve` (optimistic update with undo toast for 3 seconds).

### E. `AttendanceHeatmapCalendar`
- Custom crisp 7-column grid (Mon–Sun) with square `6px`-radius day cells color-coded by semantic tokens (`Present`, `Late`, `Half-Day`, `Leave`, `Weekly Off`, `Holiday`, `Absent`).
- Tapping any day opens a bottom drawer with exact punch pairs (`IN 08:57 · Biometric Gate 1`, `OUT 17:34 · Biometric Gate 1`), net hours (`08h 37m`), overtime (`00h 07m`), and `Request Correction` CTA.

---

## 6. Screen-by-Screen Coverage (All 12 Modules)

1. **Dashboard**:
   - *HR Cockpit*: Live attendance stacked bar (`Present / Late / On Leave / Absent`), Monthly Payroll burn card (`Pending Run` vs `Disbursed`), Pending Approvals count, Dept Attendance breakdown, Upcoming Holidays/Birthdays/Events, Announcements ticker.
   - *Manager Overview*: Team attendance today, Shift coverage warning, Pending approvals, Team task completion %, Top KPI performers.
   - *Employee Home*: `TimecardPunchPad`, Today's Shift & Hours, Quick Tiles (Apply Leave, My Payslip, My Tasks, Attendance Log), Latest Circulars.
2. **Employee Management**:
   - Searchable/filterable directory (by Dept, Branch, Employment Type: Factory/Office, Status: Active/Probation/Exited).
   - Multi-step clean Registration Wizard (Personal -> Job & Shift -> Salary Structure -> KYC & Emergency Contact -> Document Upload).
   - Employee Profile with tabbed sections: `Overview`, `Attendance`, `Leave`, `Salary`, `Docs`, `Assets/Audit`.
3. **Attendance Management**:
   - Real-time Floor Monitor (live SSE stream of biometric + mobile punches), Late/Early tab, Correction Requests queue, Manual Admin Entry sheet, Monthly Muster Roll view.
4. **Leave Management**:
   - Balance Cards (CL, SL, EL, Comp-Off), Apply Leave sheet (auto-calculates working days, warns on Sandwich Rule & overlapping leaves!), Approval Queue, Company Holiday Calendar.
5. **Shift Management**:
   - Shift Templates list, Weekly/Monthly Roster Grid (horizontal scroll by employee × 7 days with sticky employee column), Bulk Assign / Rotational Pattern generator, Shift Swap approvals.
6. **Payroll Management**:
   - Monthly Payroll Cycle Stepper (`1. Lock Attendance` -> `2. Review Exceptions & OT` -> `3. Compute & Preview` -> `4. Lock & Generate Payslips` -> `5. Mark Paid / Bank NEFT Sheet`).
   - Employee Salary Configurator (CTC auto-split or custom component setup with live PF/ESI eligibility preview).
   - Payslip Ledger + Payment History.
7. **Performance Management**:
   - KPI Setup per Role/Employee (weighted % totaling 100%), Monthly Evaluation Scorecard (Self-review + Manager rating + Comments), Recognition Wall (Star Performer / Zero-Late Streak badges), Performance History trend.
8. **Task & Work Management**:
   - Kanban-lite / Segmented List (`To Do`, `In Progress`, `Review`, `Done`) with Priority tags (`Urgent`, `High`, `Normal`), Deadline countdown, Department filter, Sub-checklist/comment thread, Completion report.
9. **Recruitment Management**:
   - Job Openings list, Candidate Pipeline board (`Applied` -> `Shortlisted` -> `Interview` -> `Offered` -> `Hired / Rejected`), Resume PDF viewer, Interview Scheduler + Scorecard, **"Convert to Employee"** button that pre-fills Module 2 Registration.
10. **Employee Self-Service (ESS)**:
    - Unified personal workspace: My Profile (request edit for phone/address/bank with HR approval), My Attendance, My Leaves, My Payslips, My Tasks, My Ratings, **HR Helpdesk / Requests** (Salary certificate, Advance, Uniform, Grievance).
11. **Notifications & Communication**:
    - Categorized Inbox (`Action Required`, `Updates`, `Announcements & Circulars`), Urgent HR Circulars requiring `"Mark as Read / Acknowledge"` confirmation receipt.
12. **Reports & Analytics**:
    - Report Gallery (Attendance Muster, Overtime Register, Leave Summary, Monthly Salary & PF/ESI Register, Dept Productivity, Payroll Cost Trend), Date/Dept Filters, Async generation progress, Instant preview + Export to `.xlsx` / `.pdf` via native Share Sheet.

---

## 7. Non-Negotiable UX Polish Checklist

- **Skeleton Loaders**: Every screen renders exact-geometry warm-gray `#ECEAE2` skeletons while fetching—zero blank screens or centered spinners on list loads.
- **Empty States**: Actionable, domain-specific (e.g., `"No pending leave requests — your team roster is clear."`).
- **Error & Offline States**: Friendly retry banner with request ID for support; offline punch banner persists across tabs until synced.
- **Keyboard & Form Ergonomics**: `KeyboardAvoidingView` + auto-scroll to invalid Zod field, Indian phone formatting (`+91 98XXX XXXXX`), IFSC uppercase auto-lookup hint, PAN/Aadhaar input masks.
- **Accessibility**: Minimum `44×44dp` tap targets on all icons/buttons, `accessibilityLabel` on status indicators (never rely on color alone—always pair color with text/icon like `L` for Late, `P` for Present).
