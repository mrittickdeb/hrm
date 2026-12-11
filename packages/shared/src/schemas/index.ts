import { z } from 'zod';
import {
  AnnouncementCategory,
  ApprovalStatus,
  CandidateStage,
  EssRequestCategory,
  EssRequestStatus,
  LeaveCode,
  PunchSource,
  ReportFormat,
  ReportType,
  Role,
  TaskPriority,
  TaskStatus,
  WorkerCategory,
} from '../enums/index.js';

export const PhoneRegex = /^\+?[1-9]\d{9,14}$/;
export const CalendarDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
export const HhmmTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');

export const LoginSchema = z.object({
  identifier: z.string().trim().min(3, 'Phone or email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  deviceId: z.string().trim().min(4).max(128),
  deviceName: z.string().trim().max(120).optional(),
});

export const MpinSetupSchema = z.object({
  pin: z.string().regex(/^\d{4,6}$/, 'MPIN must be 4 to 6 digits'),
});

export const MpinLoginSchema = z.object({
  identifier: z.string().trim().min(3),
  pin: z.string().regex(/^\d{4,6}$/),
  deviceId: z.string().trim().min(4).max(128),
});

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().min(20),
  deviceId: z.string().trim().min(4).max(128),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(6),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters')
    .regex(/[A-Z]/, 'Must contain an uppercase letter')
    .regex(/[a-z]/, 'Must contain a lowercase letter')
    .regex(/\d/, 'Must contain a number'),
});

export const PresignUploadSchema = z.object({
  purpose: z.enum(['EMPLOYEE_DOC', 'SELFIE_PUNCH', 'LEAVE_ATTACHMENT', 'RESUME', 'ANNOUNCEMENT']),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  sizeBytes: z.number().int().positive().max(10 * 1024 * 1024, 'Max file size is 10 MB'),
  employeeId: z.string().optional(),
});

export const CreateEmployeeSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z.string().regex(PhoneRegex, 'Invalid phone number'),
  email: z.string().email().optional().nullable(),
  role: z.enum([Role.EMPLOYEE, Role.MANAGER, Role.HR_ADMIN, Role.SUPER_ADMIN]).default(Role.EMPLOYEE),
  departmentId: z.string().min(1),
  designationId: z.string().min(1),
  locationId: z.string().min(1),
  managerId: z.string().optional().nullable(),
  workerCategory: z
    .enum([WorkerCategory.FACTORY_SHIFT, WorkerCategory.OFFICE_FIXED, WorkerCategory.FIELD_SALES])
    .default(WorkerCategory.FACTORY_SHIFT),
  joiningDate: CalendarDateSchema,
  biometricUserId: z.string().trim().max(40).optional().nullable(),
  isPfApplicable: z.boolean().default(true),
  isPfCappedAt15k: z.boolean().default(true),
  isEsicApplicable: z.boolean().default(true),
  isPtApplicable: z.boolean().default(true),
  isOvertimeEligible: z.boolean().default(true),
});

export const MobilePunchSchema = z.object({
  clientOfflineId: z.string().uuid(),
  punchTimeIso: z.string().datetime({ offset: true }),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  gpsAccuracyMeters: z.number().int().min(0).max(5000),
  isMockLocation: z.boolean().default(false),
  selfiePhotoKey: z.string().optional(),
  source: z.literal(PunchSource.MOBILE_GPS).default(PunchSource.MOBILE_GPS),
});

export const LeavePreviewSchema = z.object({
  leaveCode: z.enum([LeaveCode.CL, LeaveCode.SL, LeaveCode.EL, LeaveCode.COMP_OFF, LeaveCode.LOP]),
  startDate: CalendarDateSchema,
  endDate: CalendarDateSchema,
  isStartHalfDay: z.boolean().default(false),
  isEndHalfDay: z.boolean().default(false),
});

export const ReviewDecisionSchema = z.object({
  decision: z.enum([ApprovalStatus.APPROVED, ApprovalStatus.REJECTED]),
  rejectionReason: z.string().trim().min(3).max(500).optional(),
}).refine(
  (data) => data.decision !== ApprovalStatus.REJECTED || Boolean(data.rejectionReason),
  { message: 'rejectionReason is required when rejecting', path: ['rejectionReason'] },
);

export const CursorPaginationSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

// ==========================================
// PHASE 2: LEAVE, SHIFT & PERFORMANCE SCHEMAS
// ==========================================

export const HalfDaySlotSchema = z.enum(['FIRST_HALF', 'SECOND_HALF']);

export const LeaveRequestCreateSchema = z
  .object({
    leaveCode: z.enum([LeaveCode.CL, LeaveCode.SL, LeaveCode.EL, LeaveCode.COMP_OFF, LeaveCode.LOP]),
    startDate: CalendarDateSchema,
    endDate: CalendarDateSchema,
    isStartHalfDay: z.boolean().default(false),
    startHalfSlot: HalfDaySlotSchema.optional(),
    isEndHalfDay: z.boolean().default(false),
    endHalfSlot: HalfDaySlotSchema.optional(),
    reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(500),
    attachmentKey: z.string().optional(),
  })
  .refine((d) => d.endDate >= d.startDate, {
    message: 'endDate must be on or after startDate',
    path: ['endDate'],
  })
  .refine((d) => !(d.startDate === d.endDate && d.isStartHalfDay && d.isEndHalfDay), {
    message: 'Single-day leave cannot mark both start and end as half-day',
    path: ['isEndHalfDay'],
  });

export const HolidayCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  date: CalendarDateSchema,
  locationId: z.string().nullable().optional(),
  isOptional: z.boolean().default(false),
});

export const ShiftTemplateCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(2).max(20).toUpperCase(),
  startTime: HhmmTimeSchema,
  endTime: HhmmTimeSchema,
  graceLateMinutes: z.number().int().min(0).max(120).default(15),
  graceEarlyMinutes: z.number().int().min(0).max(120).default(10),
  minFullDayMinutes: z.number().int().min(60).max(720).default(450),
  minHalfDayMinutes: z.number().int().min(60).max(480).default(240),
  breakMinutes: z.number().int().min(0).max(180).default(30),
  overtimeThresholdMins: z.number().int().min(120).max(720).default(480),
});

export const ShiftRosterAssignSchema = z.object({
  mode: z.enum(['DIRECT', 'ROTATIONAL']).default('DIRECT'),
  employeeIds: z.array(z.string().min(1)).min(1),
  shiftTemplateIds: z.array(z.string().min(1)).min(1),
  startDate: CalendarDateSchema,
  endDate: CalendarDateSchema,
  weeklyOffWeekday: z.number().int().min(0).max(6).default(0), // 0 = Sunday
  rotationDays: z.number().int().min(1).max(30).default(7),
});

export const ShiftSwapCreateSchema = z.object({
  targetEmployeeId: z.string().min(1),
  rosterDate: CalendarDateSchema,
  reason: z.string().trim().min(5).max(300),
});

export const KpiTemplateCreateSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(5).max(400),
  departmentId: z.string().nullable().optional(),
  defaultWeight: z.number().int().min(5).max(100),
  metricUnit: z.string().trim().min(1).max(30),
  targetValue: z.number().positive(),
});

export const KpiAssignBatchSchema = z
  .object({
    employeeId: z.string().min(1),
    cycleYear: z.number().int().min(2020).max(2100),
    cycleMonth: z.number().int().min(0).max(12),
    kpis: z
      .array(
        z.object({
          title: z.string().trim().min(2).max(120),
          weightPercent: z.number().int().min(1).max(100),
          targetValue: z.number().positive(),
        }),
      )
      .min(1),
  })
  .refine(
    (d) => d.kpis.reduce((sum, k) => sum + k.weightPercent, 0) === 100,
    { message: 'Assigned KPI weights must sum to exactly 100%', path: ['kpis'] },
  );

export const KpiSelfUpdateSchema = z.object({
  achievedValue: z.number().min(0),
  selfScore: z.number().min(1).max(5),
});

export const PerformanceEvaluationCreateSchema = z.object({
  employeeId: z.string().min(1),
  cycleYear: z.number().int().min(2020).max(2100),
  cycleMonth: z.number().int().min(0).max(12),
  overallRating: z.number().min(1).max(5),
  taskScore: z.number().min(0).max(100).optional(),
  attendanceScore: z.number().min(0).max(100).optional(),
  feedback: z.string().trim().min(5).max(1000),
  kpiScores: z
    .array(
      z.object({
        kpiAssignmentId: z.string().min(1),
        managerScore: z.number().min(1).max(5),
      }),
    )
    .optional(),
});

export const RecognitionCreateSchema = z.object({
  employeeId: z.string().min(1),
  badgeTitle: z.string().trim().min(3).max(80),
  note: z.string().trim().min(5).max(400),
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2020).max(2100),
});

// ==========================================
// PHASE 3: TASKS, ESS & NOTIFICATIONS SCHEMAS
// ==========================================

export const TaskCreateSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(1500).optional(),
  departmentId: z.string().nullable().optional(),
  assigneeId: z.string().min(1),
  priority: z
    .enum([TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT])
    .default(TaskPriority.MEDIUM),
  dueDateIso: z.string().datetime({ offset: true }),
});

export const TaskStatusUpdateSchema = z.object({
  status: z.enum([
    TaskStatus.TODO,
    TaskStatus.IN_PROGRESS,
    TaskStatus.IN_REVIEW,
    TaskStatus.COMPLETED,
    TaskStatus.CANCELLED,
  ]),
  progressPct: z.number().int().min(0).max(100).optional(),
});

export const TaskCommentCreateSchema = z.object({
  body: z.string().trim().min(1).max(1000),
});

export const EssRequestCreateSchema = z.object({
  category: z.enum([
    EssRequestCategory.PROFILE_UPDATE,
    EssRequestCategory.SALARY_CERT,
    EssRequestCategory.ADVANCE,
    EssRequestCategory.UNIFORM,
    EssRequestCategory.GRIEVANCE,
  ]),
  subject: z.string().trim().min(4).max(160),
  payloadJson: z.record(z.unknown()).optional(),
});

export const EssRequestResolveSchema = z.object({
  status: z.enum([EssRequestStatus.IN_PROGRESS, EssRequestStatus.RESOLVED, EssRequestStatus.REJECTED]),
  resolutionNote: z.string().trim().min(3).max(500),
  applyProfileChanges: z.boolean().default(false),
});

export const AnnouncementCreateSchema = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(5).max(4000),
  category: z
    .enum([
      AnnouncementCategory.ANNOUNCEMENT,
      AnnouncementCategory.HR_CIRCULAR,
      AnnouncementCategory.EVENT,
      AnnouncementCategory.HOLIDAY,
    ])
    .default(AnnouncementCategory.ANNOUNCEMENT),
  departmentId: z.string().nullable().optional(),
  requireAck: z.boolean().default(false),
  attachmentKey: z.string().nullable().optional(),
  expiresAtIso: z.string().datetime({ offset: true }).nullable().optional(),
});

export const PushTokenRegisterSchema = z.object({
  expoToken: z.string().trim().min(10).max(255),
  platform: z.enum(['android', 'ios']),
  deviceId: z.string().trim().min(4).max(128),
});

// ==========================================
// PHASE 4: RECRUITMENT & REPORTS SCHEMAS
// ==========================================

export const JobPostingCreateSchema = z.object({
  title: z.string().trim().min(3).max(120),
  departmentId: z.string().min(1),
  designationId: z.string().min(1),
  locationId: z.string().min(1),
  openingsCount: z.number().int().min(1).max(200).default(1),
  salaryMinPaise: z.number().int().nonnegative().nullable().optional(),
  salaryMaxPaise: z.number().int().nonnegative().nullable().optional(),
  description: z.string().trim().min(10).max(4000),
});

export const CandidateCreateSchema = z.object({
  jobPostingId: z.string().min(1),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().regex(PhoneRegex, 'Invalid phone number'),
  email: z.string().email().nullable().optional(),
  resumeStorageKey: z.string().min(5).max(400),
  experienceYears: z.number().min(0).max(50).nullable().optional(),
  expectedSalaryPaise: z.number().int().nonnegative().nullable().optional(),
});

export const CandidateStageUpdateSchema = z.object({
  stage: z.enum([
    CandidateStage.APPLIED,
    CandidateStage.SCREENING,
    CandidateStage.SHORTLISTED,
    CandidateStage.INTERVIEW_SCHEDULED,
    CandidateStage.INTERVIEWED,
    CandidateStage.OFFERED,
    CandidateStage.HIRED,
    CandidateStage.REJECTED,
    CandidateStage.WITHDRAWN,
  ]),
  interviewAtIso: z.string().datetime({ offset: true }).nullable().optional(),
  interviewerId: z.string().nullable().optional(),
  evaluationScore: z.number().min(1).max(5).nullable().optional(),
  evaluationNotes: z.string().trim().max(1000).nullable().optional(),
});

export const CandidateOnboardSchema = z.object({
  joiningDate: CalendarDateSchema,
  workerCategory: z
    .enum([WorkerCategory.FACTORY_SHIFT, WorkerCategory.OFFICE_FIXED, WorkerCategory.FIELD_SALES])
    .default(WorkerCategory.FACTORY_SHIFT),
  managerId: z.string().nullable().optional(),
  monthlyCtcPaise: z.number().int().positive(),
  basicPaise: z.number().int().nonnegative(),
  hraPaise: z.number().int().nonnegative(),
  conveyancePaise: z.number().int().nonnegative().default(0),
  specialAllowancePaise: z.number().int().nonnegative().default(0),
});

export const ReportGenerateSchema = z.object({
  reportType: z.enum([
    ReportType.ATTENDANCE_MUSTER,
    ReportType.OVERTIME,
    ReportType.LEAVE_SUMMARY,
    ReportType.SALARY_REGISTER,
    ReportType.PF_ECR,
    ReportType.ESI_CHALLAN,
    ReportType.PRODUCTIVITY,
  ]),
  format: z.enum([ReportFormat.XLSX, ReportFormat.PDF]),
  year: z.number().int().min(2020).max(2100),
  month: z.number().int().min(1).max(12),
  departmentId: z.string().nullable().optional(),
});

// ==========================================
// PHASE 5: BIOMETRIC DEVICE & INGEST SCHEMAS
// ==========================================

export const BiometricPunchItemSchema = z.object({
  externalPunchId: z.string().trim().min(1).max(120),
  biometricUserId: z.string().trim().min(1).max(40),
  punchTimeIso: z.string().datetime({ offset: true }),
});

export const BiometricIngestBatchSchema = z.object({
  punches: z.array(BiometricPunchItemSchema).min(1).max(200),
  syncCursor: z.string().max(120).optional(),
});

export const BiometricHeartbeatSchema = z.object({
  queueDepth: z.number().int().min(0).default(0),
  agentVersion: z.string().trim().max(40).optional(),
  syncCursor: z.string().max(120).optional(),
});

export const BiometricDeviceCreateSchema = z.object({
  deviceCode: z.string().trim().min(2).max(40).toUpperCase(),
  name: z.string().trim().min(2).max(100),
  locationId: z.string().min(1),
  ipAddress: z.string().trim().max(64).nullable().optional(),
});

export const MapBiometricUserSchema = z.object({
  employeeId: z.string().min(1),
});
