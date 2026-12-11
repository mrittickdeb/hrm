export const Role = {
  EMPLOYEE: 'EMPLOYEE',
  MANAGER: 'MANAGER',
  HR_ADMIN: 'HR_ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
} as const;
export type Role = (typeof Role)[keyof typeof Role];

export const WorkerCategory = {
  FACTORY_SHIFT: 'FACTORY_SHIFT',
  OFFICE_FIXED: 'OFFICE_FIXED',
  FIELD_SALES: 'FIELD_SALES',
} as const;
export type WorkerCategory = (typeof WorkerCategory)[keyof typeof WorkerCategory];

export const EmploymentStatus = {
  PROBATION: 'PROBATION',
  CONFIRMED: 'CONFIRMED',
  NOTICE_PERIOD: 'NOTICE_PERIOD',
  RESIGNED: 'RESIGNED',
  TERMINATED: 'TERMINATED',
  ABSCONDING: 'ABSCONDING',
} as const;
export type EmploymentStatus = (typeof EmploymentStatus)[keyof typeof EmploymentStatus];

export const AttendanceStatus = {
  PRESENT: 'PRESENT',
  LATE: 'LATE',
  HALF_DAY: 'HALF_DAY',
  ABSENT: 'ABSENT',
  ON_LEAVE: 'ON_LEAVE',
  HOLIDAY: 'HOLIDAY',
  WEEKLY_OFF: 'WEEKLY_OFF',
  MISSING_OUT_PUNCH: 'MISSING_OUT_PUNCH',
} as const;
export type AttendanceStatus = (typeof AttendanceStatus)[keyof typeof AttendanceStatus];

export const PunchSource = {
  MOBILE_GPS: 'MOBILE_GPS',
  BIOMETRIC_DEVICE: 'BIOMETRIC_DEVICE',
  ADMIN_MANUAL: 'ADMIN_MANUAL',
  CORRECTION_APPROVED: 'CORRECTION_APPROVED',
} as const;
export type PunchSource = (typeof PunchSource)[keyof typeof PunchSource];

export const ApprovalStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
} as const;
export type ApprovalStatus = (typeof ApprovalStatus)[keyof typeof ApprovalStatus];

export const LeaveCode = {
  CL: 'CL',
  SL: 'SL',
  EL: 'EL',
  COMP_OFF: 'COMP_OFF',
  LOP: 'LOP',
} as const;
export type LeaveCode = (typeof LeaveCode)[keyof typeof LeaveCode];

export const PayrollRunStatus = {
  DRAFT: 'DRAFT',
  CALCULATING: 'CALCULATING',
  REVIEW: 'REVIEW',
  LOCKED: 'LOCKED',
  PAID: 'PAID',
  VOID: 'VOID',
} as const;
export type PayrollRunStatus = (typeof PayrollRunStatus)[keyof typeof PayrollRunStatus];

export const TaskPriority = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  URGENT: 'URGENT',
} as const;
export type TaskPriority = (typeof TaskPriority)[keyof typeof TaskPriority];

export const TaskStatus = {
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  IN_REVIEW: 'IN_REVIEW',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type TaskStatus = (typeof TaskStatus)[keyof typeof TaskStatus];

export const EssRequestCategory = {
  PROFILE_UPDATE: 'PROFILE_UPDATE',
  SALARY_CERT: 'SALARY_CERT',
  ADVANCE: 'ADVANCE',
  UNIFORM: 'UNIFORM',
  GRIEVANCE: 'GRIEVANCE',
} as const;
export type EssRequestCategory = (typeof EssRequestCategory)[keyof typeof EssRequestCategory];

export const EssRequestStatus = {
  OPEN: 'OPEN',
  IN_PROGRESS: 'IN_PROGRESS',
  RESOLVED: 'RESOLVED',
  REJECTED: 'REJECTED',
} as const;
export type EssRequestStatus = (typeof EssRequestStatus)[keyof typeof EssRequestStatus];

export const AnnouncementCategory = {
  ANNOUNCEMENT: 'ANNOUNCEMENT',
  HR_CIRCULAR: 'HR_CIRCULAR',
  EVENT: 'EVENT',
  HOLIDAY: 'HOLIDAY',
} as const;
export type AnnouncementCategory = (typeof AnnouncementCategory)[keyof typeof AnnouncementCategory];

export const NotificationType = {
  ATTENDANCE: 'ATTENDANCE',
  LEAVE: 'LEAVE',
  PAYROLL: 'PAYROLL',
  TASK: 'TASK',
  CIRCULAR: 'CIRCULAR',
  SYSTEM: 'SYSTEM',
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

export const CandidateStage = {
  APPLIED: 'APPLIED',
  SCREENING: 'SCREENING',
  SHORTLISTED: 'SHORTLISTED',
  INTERVIEW_SCHEDULED: 'INTERVIEW_SCHEDULED',
  INTERVIEWED: 'INTERVIEWED',
  OFFERED: 'OFFERED',
  HIRED: 'HIRED',
  REJECTED: 'REJECTED',
  WITHDRAWN: 'WITHDRAWN',
} as const;
export type CandidateStage = (typeof CandidateStage)[keyof typeof CandidateStage];

export const ReportType = {
  ATTENDANCE_MUSTER: 'ATTENDANCE_MUSTER',
  OVERTIME: 'OVERTIME',
  LEAVE_SUMMARY: 'LEAVE_SUMMARY',
  SALARY_REGISTER: 'SALARY_REGISTER',
  PF_ECR: 'PF_ECR',
  ESI_CHALLAN: 'ESI_CHALLAN',
  PRODUCTIVITY: 'PRODUCTIVITY',
} as const;
export type ReportType = (typeof ReportType)[keyof typeof ReportType];

export const ReportFormat = {
  XLSX: 'XLSX',
  PDF: 'PDF',
} as const;
export type ReportFormat = (typeof ReportFormat)[keyof typeof ReportFormat];

export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  ACCOUNT_LOCKED: 'ACCOUNT_LOCKED',
  TOKEN_REUSE_DETECTED: 'TOKEN_REUSE_DETECTED',
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  INSUFFICIENT_LEAVE_BALANCE: 'INSUFFICIENT_LEAVE_BALANCE',
  OVERLAPPING_LEAVE: 'OVERLAPPING_LEAVE',
  PAYROLL_PERIOD_LOCKED: 'PAYROLL_PERIOD_LOCKED',
  MOCK_LOCATION_DETECTED: 'MOCK_LOCATION_DETECTED',
  OUTSIDE_GEOFENCE: 'OUTSIDE_GEOFENCE',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
