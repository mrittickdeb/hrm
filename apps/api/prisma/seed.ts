import {
  PrismaClient,
  Role,
  WorkerCategory,
  EmploymentStatus,
  LeaveCode,
  AttendanceStatus,
  PunchSource,
  ApprovalStatus,
  PayrollRunStatus,
  TaskPriority,
  TaskStatus,
  CandidateStage,
} from '@prisma/client';
import {
  addCalendarDays,
  daysInMonth,
  parseCalendarDate,
  rupeesToPaise,
  toIstDateString,
} from '@sukhochaya/shared';
import { computeEmployeePayslip } from '../src/modules/payroll/payroll.engine.js';
import { hashSecret } from '../src/utils/crypto.js';

const prisma = new PrismaClient();

function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

function istTime(dateStr: string, hhmm: string): Date {
  return new Date(`${dateStr}T${hhmm}:00+05:30`);
}

async function main() {
  console.log('Seeding comprehensive client showcase data for Sukhochaya Trading Pvt. Ltd. HRMS...');

  const now = new Date();
  const todayIst = toIstDateString(now);
  const currentYear = Number(todayIst.slice(0, 4));
  const currentMonth = Number(todayIst.slice(5, 7));
  const prev1 = shiftMonth(currentYear, currentMonth, -1);
  const prev2 = shiftMonth(currentYear, currentMonth, -2);

  // ==========================================
  // 1. LOCATIONS, DEPARTMENTS & DESIGNATIONS
  // ==========================================
  const plant1 = await prisma.location.upsert({
    where: { code: 'HOWRAH-P1' },
    update: {},
    create: {
      code: 'HOWRAH-P1',
      name: 'Sukhochaya Plant 1 - Howrah',
      address: 'NH-6 Industrial Estate, Dhulagarh, Howrah, WB 711302',
      latitude: 22.5726,
      longitude: 88.1872,
      geofenceRadius: 200,
      stateCode: 'WB',
    },
  });

  const headOffice = await prisma.location.upsert({
    where: { code: 'KOL-HO' },
    update: {},
    create: {
      code: 'KOL-HO',
      name: 'Sukhochaya Head Office - Kolkata',
      address: 'Park Street Commercial Chambers, Kolkata, WB 700016',
      latitude: 22.5535,
      longitude: 88.3526,
      geofenceRadius: 150,
      stateCode: 'WB',
    },
  });

  const siliguriHub = await prisma.location.upsert({
    where: { code: 'SILIGURI-WH' },
    update: {},
    create: {
      code: 'SILIGURI-WH',
      name: 'Siliguri Distribution Hub',
      address: 'Sevoke Road Industrial Park, Siliguri, WB 734001',
      latitude: 26.7271,
      longitude: 88.3953,
      geofenceRadius: 250,
      stateCode: 'WB',
    },
  });

  const deptProd = await prisma.department.upsert({
    where: { code: 'PROD' },
    update: {},
    create: { code: 'PROD', name: 'Production & Packaging' },
  });
  const deptSales = await prisma.department.upsert({
    where: { code: 'SALES' },
    update: {},
    create: { code: 'SALES', name: 'Trading & Sales' },
  });
  const deptHr = await prisma.department.upsert({
    where: { code: 'HR' },
    update: {},
    create: { code: 'HR', name: 'Human Resources & Admin' },
  });
  const deptAccts = await prisma.department.upsert({
    where: { code: 'ACCTS' },
    update: {},
    create: { code: 'ACCTS', name: 'Accounts & Finance' },
  });
  const deptLog = await prisma.department.upsert({
    where: { code: 'LOG' },
    update: {},
    create: { code: 'LOG', name: 'Warehouse & Logistics' },
  });

  const desigDirector = await prisma.designation.upsert({
    where: { title: 'Director' },
    update: {},
    create: { title: 'Director', level: 5 },
  });
  const desigHrMgr = await prisma.designation.upsert({
    where: { title: 'HR Manager' },
    update: {},
    create: { title: 'HR Manager', level: 4 },
  });
  const desigHrExec = await prisma.designation.upsert({
    where: { title: 'Senior HR Executive' },
    update: {},
    create: { title: 'Senior HR Executive', level: 3 },
  });
  const desigPlantMgr = await prisma.designation.upsert({
    where: { title: 'Plant Supervisor' },
    update: {},
    create: { title: 'Plant Supervisor', level: 3 },
  });
  const desigSalesMgr = await prisma.designation.upsert({
    where: { title: 'Sales Manager' },
    update: {},
    create: { title: 'Sales Manager', level: 4 },
  });
  const desigAcctsMgr = await prisma.designation.upsert({
    where: { title: 'Accounts Manager' },
    update: {},
    create: { title: 'Accounts Manager', level: 4 },
  });
  const desigOperator = await prisma.designation.upsert({
    where: { title: 'Machine Operator' },
    update: {},
    create: { title: 'Machine Operator', level: 1 },
  });
  const desigQc = await prisma.designation.upsert({
    where: { title: 'Quality Inspector' },
    update: {},
    create: { title: 'Quality Inspector', level: 2 },
  });
  const desigSalesExec = await prisma.designation.upsert({
    where: { title: 'Sales Executive' },
    update: {},
    create: { title: 'Sales Executive', level: 2 },
  });
  const desigWarehouse = await prisma.designation.upsert({
    where: { title: 'Warehouse Executive' },
    update: {},
    create: { title: 'Warehouse Executive', level: 2 },
  });
  const desigAccountant = await prisma.designation.upsert({
    where: { title: 'Accountant' },
    update: {},
    create: { title: 'Accountant', level: 2 },
  });

  // ==========================================
  // 2. SHIFT TEMPLATES & LEAVE POLICIES
  // ==========================================
  const shiftGen = await prisma.shiftTemplate.upsert({
    where: { code: 'GEN' },
    update: {},
    create: {
      code: 'GEN',
      name: 'General Office Shift',
      startTime: '09:30',
      endTime: '18:30',
      isCrossMidnight: false,
      graceLateMinutes: 15,
      minFullDayMinutes: 450,
      minHalfDayMinutes: 240,
      breakMinutes: 60,
      overtimeThresholdMins: 480,
    },
  });

  const shiftA = await prisma.shiftTemplate.upsert({
    where: { code: 'SHIFT-A' },
    update: {},
    create: {
      code: 'SHIFT-A',
      name: 'Morning Shift A',
      startTime: '06:00',
      endTime: '14:00',
      isCrossMidnight: false,
      graceLateMinutes: 10,
      minFullDayMinutes: 420,
      minHalfDayMinutes: 210,
      breakMinutes: 30,
      overtimeThresholdMins: 450,
    },
  });

  const shiftB = await prisma.shiftTemplate.upsert({
    where: { code: 'SHIFT-B' },
    update: {},
    create: {
      code: 'SHIFT-B',
      name: 'Afternoon Shift B',
      startTime: '14:00',
      endTime: '22:00',
      isCrossMidnight: false,
      graceLateMinutes: 10,
      minFullDayMinutes: 420,
      minHalfDayMinutes: 210,
      breakMinutes: 30,
      overtimeThresholdMins: 450,
    },
  });

  const shiftC = await prisma.shiftTemplate.upsert({
    where: { code: 'SHIFT-C' },
    update: {},
    create: {
      code: 'SHIFT-C',
      name: 'Night Shift C',
      startTime: '22:00',
      endTime: '06:00',
      isCrossMidnight: true,
      graceLateMinutes: 10,
      minFullDayMinutes: 420,
      minHalfDayMinutes: 210,
      breakMinutes: 30,
      overtimeThresholdMins: 450,
    },
  });

  const policies = [
    {
      code: LeaveCode.CL,
      name: 'Casual Leave',
      annualQuota: 8.0,
      accrualMode: 'ANNUAL_FRONTLOAD',
      maxCarryForward: 0,
      allowHalfDay: true,
      applySandwichRule: true,
    },
    {
      code: LeaveCode.SL,
      name: 'Sick Leave',
      annualQuota: 7.0,
      accrualMode: 'ANNUAL_FRONTLOAD',
      maxCarryForward: 0,
      allowHalfDay: true,
      applySandwichRule: false,
      requireDocAfterDays: 2,
    },
    {
      code: LeaveCode.EL,
      name: 'Earned Leave',
      annualQuota: 15.0,
      accrualMode: 'MONTHLY_PRORATA',
      maxCarryForward: 30.0,
      allowHalfDay: false,
      applySandwichRule: true,
    },
  ];

  for (const p of policies) {
    await prisma.leavePolicy.upsert({
      where: { code: p.code },
      update: {},
      create: p,
    });
  }

  // ==========================================
  // 3. EMPLOYEES & USERS (12 LOGINS, ALL ROLES)
  // ==========================================
  await prisma.employeeSequence.upsert({
    where: { year: currentYear },
    update: { lastValue: 12 },
    create: { year: currentYear, lastValue: 12 },
  });

  const defaultPassHash = await hashSecret('Sukhochaya@2026');
  const defaultPinHash = await hashSecret('1234');

  interface SeededEmp {
    id: string;
    userId: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    role: Role;
    departmentId: string;
    locationId: string;
    joiningDate: string;
    workerCategory: WorkerCategory;
    isOvertimeEligible: boolean;
    monthlyCtcPaise: number;
    basicPaise: number;
    hraPaise: number;
    conveyancePaise: number;
    specialAllowancePaise: number;
    panNumber: string;
    uanNumber: string;
    esicNumber: string | null;
    bankAccountNumber: string;
    bankIfsc: string;
  }

  const allSeeded: SeededEmp[] = [];

  async function seedUserEmployee(input: {
    code: string;
    phone: string;
    email: string;
    role: Role;
    firstName: string;
    lastName: string;
    deptId: string;
    desigId: string;
    locId: string;
    managerId?: string;
    category: WorkerCategory;
    monthlyCtcRupees: number;
    biometricUserId?: string;
    panNumber: string;
    uanNumber: string;
    esicNumber?: string | null;
    bankAccount: string;
    bankIfsc: string;
    bankName: string;
    emergencyName: string;
    emergencyPhone: string;
    joiningDate?: string;
    setMpin?: boolean;
  }): Promise<SeededEmp> {
    const user = await prisma.user.upsert({
      where: { phone: input.phone },
      update: {
        role: input.role,
        mustChangePassword: false,
        ...(input.setMpin ? { pinHash: defaultPinHash } : {}),
      },
      create: {
        phone: input.phone,
        email: input.email,
        passwordHash: defaultPassHash,
        ...(input.setMpin ? { pinHash: defaultPinHash } : {}),
        role: input.role,
        mustChangePassword: false,
      },
    });

    const joinDateStr = input.joiningDate ?? '2025-01-01';
    const emp = await prisma.employee.upsert({
      where: { employeeCode: input.code },
      update: {
        managerId: input.managerId ?? null,
        departmentId: input.deptId,
        designationId: input.desigId,
        locationId: input.locId,
        panNumber: input.panNumber,
        uanNumber: input.uanNumber,
        esicNumber: input.esicNumber ?? null,
        bankAccountName: `${input.firstName} ${input.lastName}`,
        bankAccountNumber: input.bankAccount,
        bankIfsc: input.bankIfsc,
        bankName: input.bankName,
        emergencyName: input.emergencyName,
        emergencyRelation: 'Family',
        emergencyPhone: input.emergencyPhone,
        ...(input.biometricUserId ? { biometricUserId: input.biometricUserId } : {}),
      },
      create: {
        employeeCode: input.code,
        userId: user.id,
        firstName: input.firstName,
        lastName: input.lastName,
        departmentId: input.deptId,
        designationId: input.desigId,
        locationId: input.locId,
        managerId: input.managerId ?? null,
        workerCategory: input.category,
        employmentStatus: EmploymentStatus.CONFIRMED,
        joiningDate: parseCalendarDate(joinDateStr),
        biometricUserId: input.biometricUserId ?? null,
        panNumber: input.panNumber,
        aadhaarLast4: input.phone.slice(-4),
        uanNumber: input.uanNumber,
        esicNumber: input.esicNumber ?? null,
        bankAccountName: `${input.firstName} ${input.lastName}`,
        bankAccountNumber: input.bankAccount,
        bankIfsc: input.bankIfsc,
        bankName: input.bankName,
        emergencyName: input.emergencyName,
        emergencyRelation: 'Family',
        emergencyPhone: input.emergencyPhone,
        isOvertimeEligible: input.category === WorkerCategory.FACTORY_SHIFT,
      },
    });

    const ctc = rupeesToPaise(input.monthlyCtcRupees);
    const basic = Math.round(ctc * 0.5);
    const hra = Math.round(ctc * 0.25);
    const conveyance = rupeesToPaise(1600);
    const special = Math.max(0, ctc - basic - hra - conveyance);

    await prisma.salaryStructure.upsert({
      where: { id: `seed_sal_${input.code}` },
      update: {},
      create: {
        id: `seed_sal_${input.code}`,
        employeeId: emp.id,
        effectiveFrom: parseCalendarDate('2025-04-01'),
        monthlyCtcPaise: ctc,
        basicPaise: basic,
        hraPaise: hra,
        conveyancePaise: conveyance,
        specialAllowancePaise: special,
        createdById: user.id,
      },
    });

    for (const bal of [
      { code: LeaveCode.CL, opening: 8, used: 1 },
      { code: LeaveCode.SL, opening: 7, used: 0 },
      { code: LeaveCode.EL, opening: 12, used: 2 },
    ]) {
      await prisma.leaveBalance.upsert({
        where: {
          employeeId_year_leaveCode: {
            employeeId: emp.id,
            year: currentYear,
            leaveCode: bal.code,
          },
        },
        update: {},
        create: {
          employeeId: emp.id,
          year: currentYear,
          leaveCode: bal.code,
          opening: bal.opening,
          used: bal.used,
        },
      });
    }

    const record: SeededEmp = {
      id: emp.id,
      userId: user.id,
      employeeCode: input.code,
      firstName: input.firstName,
      lastName: input.lastName,
      role: input.role,
      departmentId: input.deptId,
      locationId: input.locId,
      joiningDate: joinDateStr,
      workerCategory: input.category,
      isOvertimeEligible: input.category === WorkerCategory.FACTORY_SHIFT,
      monthlyCtcPaise: ctc,
      basicPaise: basic,
      hraPaise: hra,
      conveyancePaise: conveyance,
      specialAllowancePaise: special,
      panNumber: input.panNumber,
      uanNumber: input.uanNumber,
      esicNumber: input.esicNumber ?? null,
      bankAccountNumber: input.bankAccount,
      bankIfsc: input.bankIfsc,
    };
    allSeeded.push(record);
    return record;
  }

  // 1. SUPER_ADMIN
  const superAdmin = await seedUserEmployee({
    code: 'SKC-2026-0001',
    phone: '+919830000001',
    email: 'admin@sukhochaya.in',
    role: Role.SUPER_ADMIN,
    firstName: 'Rajesh',
    lastName: 'Agarwal',
    deptId: deptHr.id,
    desigId: desigDirector.id,
    locId: headOffice.id,
    category: WorkerCategory.OFFICE_FIXED,
    monthlyCtcRupees: 120000,
    biometricUserId: '1001',
    panNumber: 'ABCDA1101K',
    uanNumber: '101234560001',
    bankAccount: '00420100991101',
    bankIfsc: 'HDFC0000042',
    bankName: 'HDFC Bank',
    emergencyName: 'Sunita Agarwal',
    emergencyPhone: '+919830099001',
    setMpin: true,
  });

  // 2. HR_ADMIN (2 accounts)
  const hrAdmin1 = await seedUserEmployee({
    code: 'SKC-2026-0002',
    phone: '+919830000002',
    email: 'hr@sukhochaya.in',
    role: Role.HR_ADMIN,
    firstName: 'Ananya',
    lastName: 'Chatterjee',
    deptId: deptHr.id,
    desigId: desigHrMgr.id,
    locId: headOffice.id,
    managerId: superAdmin.id,
    category: WorkerCategory.OFFICE_FIXED,
    monthlyCtcRupees: 65000,
    biometricUserId: '1002',
    panNumber: 'BBCPC2202M',
    uanNumber: '101234560002',
    bankAccount: '00420100991102',
    bankIfsc: 'HDFC0000042',
    bankName: 'HDFC Bank',
    emergencyName: 'Dipak Chatterjee',
    emergencyPhone: '+919830099002',
    setMpin: true,
  });

  const hrAdmin2 = await seedUserEmployee({
    code: 'SKC-2026-0006',
    phone: '+919830000006',
    email: 'ritwik.hr@sukhochaya.in',
    role: Role.HR_ADMIN,
    firstName: 'Ritwik',
    lastName: 'Sen',
    deptId: deptHr.id,
    desigId: desigHrExec.id,
    locId: headOffice.id,
    managerId: hrAdmin1.id,
    category: WorkerCategory.OFFICE_FIXED,
    monthlyCtcRupees: 38000,
    biometricUserId: '1006',
    panNumber: 'CCDPS3306R',
    uanNumber: '101234560006',
    bankAccount: '00420100991106',
    bankIfsc: 'ICIC0000105',
    bankName: 'ICICI Bank',
    emergencyName: 'Mita Sen',
    emergencyPhone: '+919830099006',
  });

  // 3. MANAGERS (3 accounts across Plant, Sales, Accounts)
  const plantMgr = await seedUserEmployee({
    code: 'SKC-2026-0003',
    phone: '+919830000003',
    email: 'plant.mgr@sukhochaya.in',
    role: Role.MANAGER,
    firstName: 'Subrata',
    lastName: 'Mondal',
    deptId: deptProd.id,
    desigId: desigPlantMgr.id,
    locId: plant1.id,
    managerId: superAdmin.id,
    category: WorkerCategory.FACTORY_SHIFT,
    monthlyCtcRupees: 42000,
    biometricUserId: '1003',
    panNumber: 'DDDPM4403A',
    uanNumber: '101234560003',
    bankAccount: '50100234880003',
    bankIfsc: 'SBIN0001204',
    bankName: 'State Bank of India',
    emergencyName: 'Kajal Mondal',
    emergencyPhone: '+919830099003',
    setMpin: true,
  });

  const salesMgr = await seedUserEmployee({
    code: 'SKC-2026-0007',
    phone: '+919830000007',
    email: 'sales.mgr@sukhochaya.in',
    role: Role.MANAGER,
    firstName: 'Debashis',
    lastName: 'Roy',
    deptId: deptSales.id,
    desigId: desigSalesMgr.id,
    locId: headOffice.id,
    managerId: superAdmin.id,
    category: WorkerCategory.FIELD_SALES,
    monthlyCtcRupees: 52000,
    biometricUserId: '1007',
    panNumber: 'EEEPR5507B',
    uanNumber: '101234560007',
    bankAccount: '50100234880007',
    bankIfsc: 'HDFC0000042',
    bankName: 'HDFC Bank',
    emergencyName: 'Rina Roy',
    emergencyPhone: '+919830099007',
  });

  const acctsMgr = await seedUserEmployee({
    code: 'SKC-2026-0008',
    phone: '+919830000008',
    email: 'accounts.mgr@sukhochaya.in',
    role: Role.MANAGER,
    firstName: 'Amitava',
    lastName: 'Bose',
    deptId: deptAccts.id,
    desigId: desigAcctsMgr.id,
    locId: headOffice.id,
    managerId: superAdmin.id,
    category: WorkerCategory.OFFICE_FIXED,
    monthlyCtcRupees: 55000,
    biometricUserId: '1008',
    panNumber: 'FFFPB6608C',
    uanNumber: '101234560008',
    bankAccount: '50100234880008',
    bankIfsc: 'AXIS0000210',
    bankName: 'Axis Bank',
    emergencyName: 'Soma Bose',
    emergencyPhone: '+919830099008',
  });

  // 4. EMPLOYEES (6 accounts across departments & shifts)
  const ramesh = await seedUserEmployee({
    code: 'SKC-2026-0004',
    phone: '+919830000004',
    email: 'ramesh.das@sukhochaya.in',
    role: Role.EMPLOYEE,
    firstName: 'Ramesh',
    lastName: 'Das',
    deptId: deptProd.id,
    desigId: desigOperator.id,
    locId: plant1.id,
    managerId: plantMgr.id,
    category: WorkerCategory.FACTORY_SHIFT,
    monthlyCtcRupees: 18500,
    biometricUserId: '1004',
    panNumber: 'GGGPD7704D',
    uanNumber: '101234560004',
    esicNumber: 'WB-31-0004004',
    bankAccount: '310044550004',
    bankIfsc: 'SBIN0001204',
    bankName: 'State Bank of India',
    emergencyName: 'Bimala Das',
    emergencyPhone: '+919830099004',
    setMpin: true,
  });

  const priya = await seedUserEmployee({
    code: 'SKC-2026-0005',
    phone: '+919830000005',
    email: 'priya.sen@sukhochaya.in',
    role: Role.EMPLOYEE,
    firstName: 'Priya',
    lastName: 'Sen',
    deptId: deptSales.id,
    desigId: desigSalesExec.id,
    locId: headOffice.id,
    managerId: salesMgr.id,
    category: WorkerCategory.FIELD_SALES,
    monthlyCtcRupees: 28000,
    biometricUserId: '1005',
    panNumber: 'HHHPS8805E',
    uanNumber: '101234560005',
    bankAccount: '310044550005',
    bankIfsc: 'HDFC0000042',
    bankName: 'HDFC Bank',
    emergencyName: 'Tapas Sen',
    emergencyPhone: '+919830099005',
  });

  const sourav = await seedUserEmployee({
    code: 'SKC-2026-0009',
    phone: '+919830000009',
    email: 'sourav.ghosh@sukhochaya.in',
    role: Role.EMPLOYEE,
    firstName: 'Sourav',
    lastName: 'Ghosh',
    deptId: deptProd.id,
    desigId: desigQc.id,
    locId: plant1.id,
    managerId: plantMgr.id,
    category: WorkerCategory.FACTORY_SHIFT,
    monthlyCtcRupees: 20500,
    biometricUserId: '1009',
    panNumber: 'IIIPG9909F',
    uanNumber: '101234560009',
    esicNumber: 'WB-31-0009009',
    bankAccount: '310044550009',
    bankIfsc: 'SBIN0001204',
    bankName: 'State Bank of India',
    emergencyName: 'Gita Ghosh',
    emergencyPhone: '+919830099009',
  });

  const moumita = await seedUserEmployee({
    code: 'SKC-2026-0010',
    phone: '+919830000010',
    email: 'moumita.paul@sukhochaya.in',
    role: Role.EMPLOYEE,
    firstName: 'Moumita',
    lastName: 'Paul',
    deptId: deptLog.id,
    desigId: desigWarehouse.id,
    locId: plant1.id,
    managerId: acctsMgr.id,
    category: WorkerCategory.FACTORY_SHIFT,
    monthlyCtcRupees: 19500,
    biometricUserId: '1010',
    panNumber: 'JJJPP1010G',
    uanNumber: '101234560010',
    esicNumber: 'WB-31-0010010',
    bankAccount: '310044550010',
    bankIfsc: 'ICIC0000105',
    bankName: 'ICICI Bank',
    emergencyName: 'Biplab Paul',
    emergencyPhone: '+919830099010',
  });

  const vikram = await seedUserEmployee({
    code: 'SKC-2026-0011',
    phone: '+919830000011',
    email: 'vikram.singh@sukhochaya.in',
    role: Role.EMPLOYEE,
    firstName: 'Vikram',
    lastName: 'Singh',
    deptId: deptSales.id,
    desigId: desigSalesExec.id,
    locId: siliguriHub.id,
    managerId: salesMgr.id,
    category: WorkerCategory.FIELD_SALES,
    monthlyCtcRupees: 29500,
    biometricUserId: '1011',
    panNumber: 'KKKPS1111H',
    uanNumber: '101234560011',
    bankAccount: '310044550011',
    bankIfsc: 'AXIS0000210',
    bankName: 'Axis Bank',
    emergencyName: 'Rakesh Singh',
    emergencyPhone: '+919830099011',
  });

  const neha = await seedUserEmployee({
    code: 'SKC-2026-0012',
    phone: '+919830000012',
    email: 'neha.verma@sukhochaya.in',
    role: Role.EMPLOYEE,
    firstName: 'Neha',
    lastName: 'Verma',
    deptId: deptAccts.id,
    desigId: desigAccountant.id,
    locId: headOffice.id,
    managerId: acctsMgr.id,
    category: WorkerCategory.OFFICE_FIXED,
    monthlyCtcRupees: 32000,
    biometricUserId: '1012',
    panNumber: 'LLLPV1212J',
    uanNumber: '101234560012',
    bankAccount: '310044550012',
    bankIfsc: 'HDFC0000042',
    bankName: 'HDFC Bank',
    emergencyName: 'Alok Verma',
    emergencyPhone: '+919830099012',
  });

  // ==========================================
  // 4. COMPANY HOLIDAYS
  // ==========================================
  const holidays = [
    { name: 'Republic Day', date: `${currentYear}-01-26`, isOptional: false },
    { name: 'Doljatra / Holi', date: `${currentYear}-03-04`, isOptional: false },
    { name: 'Poila Boishakh (Bengali New Year)', date: `${currentYear}-04-15`, isOptional: false },
    { name: 'Independence Day', date: `${currentYear}-08-15`, isOptional: false },
    { name: 'Durga Puja - Maha Ashtami', date: `${currentYear}-10-19`, isOptional: false },
    { name: 'Diwali / Kali Puja', date: `${currentYear}-11-08`, isOptional: false },
    { name: 'Christmas Day', date: `${currentYear}-12-25`, isOptional: false },
  ];

  for (const h of holidays) {
    const dt = parseCalendarDate(h.date);
    const exists = await prisma.holiday.findFirst({ where: { date: dt, locationId: null } });
    if (!exists) {
      await prisma.holiday.create({
        data: { name: h.name, date: dt, locationId: null, isOptional: h.isOptional, year: currentYear },
      });
    }
  }

  // ==========================================
  // 5. BIOMETRIC DEVICES
  // ==========================================
  const bioSecretHash = await hashSecret('demo-device-secret-2026');
  const devPlant = await prisma.biometricDevice.upsert({
    where: { deviceCode: 'BIO-HOWRAH-01' },
    update: { lastHeartbeat: now, lastSyncCursor: 'cursor_9042' },
    create: {
      deviceCode: 'BIO-HOWRAH-01',
      name: 'Plant 1 Main Gate ESSl X990',
      locationId: plant1.id,
      ipAddress: '192.168.10.24',
      apiSecretHash: bioSecretHash,
      lastHeartbeat: now,
      lastSyncCursor: 'cursor_9042',
    },
  });

  await prisma.biometricDevice.upsert({
    where: { deviceCode: 'BIO-KOLHO-01' },
    update: { lastHeartbeat: now, lastSyncCursor: 'cursor_3120' },
    create: {
      deviceCode: 'BIO-KOLHO-01',
      name: 'Head Office Reception Terminal',
      locationId: headOffice.id,
      ipAddress: '192.168.1.50',
      apiSecretHash: bioSecretHash,
      lastHeartbeat: now,
      lastSyncCursor: 'cursor_3120',
    },
  });

  // ==========================================
  // 6. ATTENDANCE DAILY & RAW PUNCHES (CURRENT + PREV MONTH)
  // ==========================================
  console.log('[1/6] Employees, holidays & biometric devices ready. Seeding attendance & punches...');
  const recentOffsets = [-21, -20, -19, -18, -17, -14, -13, -12, -11, -10, -7, -6, -5, -4, -3, -2, -1, 0];
  const attendanceDailyRows: Array<{
    employeeId: string;
    attendanceDate: Date;
    shiftTemplateId: string;
    status: AttendanceStatus;
    firstIn: Date | null;
    lastOut: Date | null;
    grossWorkedMinutes: number;
    netWorkedMinutes: number;
    lateByMinutes: number;
    earlyExitMinutes: number;
    overtimeMinutes: number;
    remarks: string | null;
  }> = [];
  const rawPunchRows: Array<{
    id: string;
    employeeId: string;
    punchTime: Date;
    source: PunchSource;
    deviceId: string | null;
    externalPunchId: string | null;
    isWithinGeofence: boolean | null;
  }> = [];

  for (let empIdx = 0; empIdx < allSeeded.length; empIdx++) {
    const emp = allSeeded[empIdx]!;
    const isFactory = emp.workerCategory === WorkerCategory.FACTORY_SHIFT;
    const shiftId = isFactory ? (empIdx % 2 === 0 ? shiftA.id : shiftB.id) : shiftGen.id;
    const inHour = isFactory ? '06:02' : '09:28';
    const outHour = isFactory ? '14:35' : '18:35';

    for (let dIdx = 0; dIdx < recentOffsets.length; dIdx++) {
      const dateStr = addCalendarDays(todayIst, recentOffsets[dIdx]!);
      const dt = parseCalendarDate(dateStr);
      const weekday = dt.getUTCDay();
      if (weekday === 0) continue; // Sunday weekly off

      const isToday = recentOffsets[dIdx] === 0;
      let status: AttendanceStatus = AttendanceStatus.PRESENT;
      let lateMins = 0;
      let otMins = isFactory ? 35 : 0;
      let firstIn: Date | null = istTime(dateStr, inHour);
      let lastOut: Date | null = isToday ? null : istTime(dateStr, outHour);
      let grossMins = isToday ? 0 : 510;
      let netMins = isToday ? 0 : 480;
      let remarks: string | null = null;

      if (isToday) {
        if (emp.employeeCode === 'SKC-2026-0009') {
          status = AttendanceStatus.LATE;
          lateMins = 28;
          firstIn = istTime(dateStr, '06:38');
        } else if (emp.employeeCode === 'SKC-2026-0010') {
          status = AttendanceStatus.ON_LEAVE;
          firstIn = null;
          remarks = 'Approved CL leave';
        } else if (emp.employeeCode === 'SKC-2026-0011') {
          status = AttendanceStatus.ABSENT;
          firstIn = null;
          remarks = 'Not yet punched in';
        } else if (emp.employeeCode === 'SKC-2026-0004') {
          // Leave Ramesh checked in without lastOut so check-out works cleanly in demo!
          status = AttendanceStatus.PRESENT;
          firstIn = istTime(dateStr, '06:04');
          lastOut = null;
        }
      } else if ((dIdx + empIdx) % 9 === 0) {
        status = AttendanceStatus.LATE;
        lateMins = 22;
        firstIn = istTime(dateStr, isFactory ? '06:32' : '09:52');
      } else if ((dIdx + empIdx) % 13 === 0) {
        status = AttendanceStatus.HALF_DAY;
        grossMins = 260;
        netMins = 240;
        lastOut = istTime(dateStr, isFactory ? '10:30' : '13:50');
      } else if (dIdx === 2 && emp.employeeCode === 'SKC-2026-0004') {
        status = AttendanceStatus.MISSING_OUT_PUNCH;
        lastOut = null;
        grossMins = 0;
        netMins = 0;
      }

      attendanceDailyRows.push({
        employeeId: emp.id,
        attendanceDate: dt,
        shiftTemplateId: shiftId,
        status,
        firstIn,
        lastOut,
        grossWorkedMinutes: grossMins,
        netWorkedMinutes: netMins,
        lateByMinutes: lateMins,
        earlyExitMinutes: 0,
        overtimeMinutes: otMins,
        remarks,
      });

      if (firstIn) {
        rawPunchRows.push({
          id: `seed_pin_${emp.employeeCode}_${dateStr}`,
          employeeId: emp.id,
          punchTime: firstIn,
          source: isFactory ? PunchSource.BIOMETRIC_DEVICE : PunchSource.MOBILE_GPS,
          deviceId: isFactory ? devPlant.id : null,
          externalPunchId: isFactory ? `EXT_IN_${emp.employeeCode}_${dateStr}` : null,
          isWithinGeofence: isFactory ? null : true,
        });
      }
      if (lastOut) {
        rawPunchRows.push({
          id: `seed_pout_${emp.employeeCode}_${dateStr}`,
          employeeId: emp.id,
          punchTime: lastOut,
          source: isFactory ? PunchSource.BIOMETRIC_DEVICE : PunchSource.MOBILE_GPS,
          deviceId: isFactory ? devPlant.id : null,
          externalPunchId: isFactory ? `EXT_OUT_${emp.employeeCode}_${dateStr}` : null,
          isWithinGeofence: isFactory ? null : true,
        });
      }
    }
  }

  await prisma.attendanceDaily.createMany({ data: attendanceDailyRows, skipDuplicates: true });
  await prisma.attendanceRawPunch.createMany({ data: rawPunchRows, skipDuplicates: true });
  console.log('[2/6] Attendance seeded. Seeding corrections & leaves...');

  // ==========================================
  // 7. ATTENDANCE CORRECTIONS (ALL ROLES)
  // ==========================================
  const corrYest = addCalendarDays(todayIst, -2);
  const corrOlder = addCalendarDays(todayIst, -5);
  const corrections = [
    {
      id: 'seed_corr_01',
      employeeId: ramesh.id,
      date: corrYest,
      inTime: '06:00',
      outTime: '14:05',
      reason: 'Forgot evening biometric scan at Line B exit gate',
      status: ApprovalStatus.PENDING,
      approverId: null,
    },
    {
      id: 'seed_corr_02',
      employeeId: sourav.id,
      date: corrYest,
      inTime: '06:05',
      outTime: '14:15',
      reason: 'Power outage delayed QC terminal punch',
      status: ApprovalStatus.PENDING,
      approverId: null,
    },
    {
      id: 'seed_corr_03',
      employeeId: priya.id,
      date: corrYest,
      inTime: '09:30',
      outTime: '18:40',
      reason: 'Direct morning distributor visit at Barasat before office check-in',
      status: ApprovalStatus.PENDING,
      approverId: null,
    },
    {
      id: 'seed_corr_04',
      employeeId: neha.id,
      date: corrYest,
      inTime: '09:25',
      outTime: '18:30',
      reason: 'GST portal filing delayed morning mobile check-in',
      status: ApprovalStatus.PENDING,
      approverId: null,
    },
    {
      id: 'seed_corr_05',
      employeeId: plantMgr.id,
      date: corrOlder,
      inTime: '06:00',
      outTime: '14:30',
      reason: 'Emergency boiler inspection before gate scanner reboot',
      status: ApprovalStatus.APPROVED,
      approverId: hrAdmin1.userId,
    },
    {
      id: 'seed_corr_06',
      employeeId: ramesh.id,
      date: corrOlder,
      inTime: '06:02',
      outTime: '14:05',
      reason: 'Fingerprint scanner damp hands retry',
      status: ApprovalStatus.APPROVED,
      approverId: plantMgr.userId,
    },
    {
      id: 'seed_corr_07',
      employeeId: hrAdmin1.id,
      date: corrOlder,
      inTime: '09:30',
      outTime: '18:45',
      reason: 'Offsite labour compliance meeting at Howrah',
      status: ApprovalStatus.APPROVED,
      approverId: superAdmin.userId,
    },
  ];

  for (const c of corrections) {
    await prisma.attendanceCorrection.upsert({
      where: { id: c.id },
      update: {},
      create: {
        id: c.id,
        employeeId: c.employeeId,
        attendanceDate: parseCalendarDate(c.date),
        requestedIn: istTime(c.date, c.inTime),
        requestedOut: istTime(c.date, c.outTime),
        reason: c.reason,
        status: c.status,
        approverId: c.approverId,
        reviewedAt: c.approverId ? now : null,
      },
    });
  }

  // ==========================================
  // 8. LEAVE REQUESTS (PENDING, APPROVED, REJECTED)
  // ==========================================
  const leaves = [
    {
      id: 'seed_leave_01',
      employeeId: ramesh.id,
      leaveCode: LeaveCode.CL,
      start: addCalendarDays(todayIst, 3),
      end: addCalendarDays(todayIst, 4),
      days: 2,
      reason: 'Attending sister wedding ceremony in Burdwan',
      status: ApprovalStatus.PENDING,
      approverId: null,
    },
    {
      id: 'seed_leave_02',
      employeeId: priya.id,
      leaveCode: LeaveCode.SL,
      start: addCalendarDays(todayIst, 2),
      end: addCalendarDays(todayIst, 2),
      days: 1,
      reason: 'Dental follow-up appointment at Kolkata clinic',
      status: ApprovalStatus.PENDING,
      approverId: null,
    },
    {
      id: 'seed_leave_03',
      employeeId: moumita.id,
      leaveCode: LeaveCode.CL,
      start: addCalendarDays(todayIst, 5),
      end: addCalendarDays(todayIst, 6),
      days: 2,
      reason: 'Family travel to Puri over the weekend',
      status: ApprovalStatus.PENDING,
      approverId: null,
    },
    {
      id: 'seed_leave_04',
      employeeId: plantMgr.id,
      leaveCode: LeaveCode.EL,
      start: addCalendarDays(todayIst, 10),
      end: addCalendarDays(todayIst, 12),
      days: 3,
      reason: 'Year-end family trip after production batch audit',
      status: ApprovalStatus.PENDING,
      approverId: null,
    },
    {
      id: 'seed_leave_05',
      employeeId: hrAdmin1.id,
      leaveCode: LeaveCode.CL,
      start: addCalendarDays(todayIst, 7),
      end: addCalendarDays(todayIst, 7),
      days: 1,
      reason: 'Personal bank & property registration work',
      status: ApprovalStatus.PENDING,
      approverId: null,
    },
    {
      id: 'seed_leave_06',
      employeeId: moumita.id,
      leaveCode: LeaveCode.CL,
      start: todayIst,
      end: todayIst,
      days: 1,
      reason: 'Home maintenance emergency',
      status: ApprovalStatus.APPROVED,
      approverId: acctsMgr.userId,
    },
    {
      id: 'seed_leave_07',
      employeeId: ramesh.id,
      leaveCode: LeaveCode.SL,
      start: addCalendarDays(todayIst, -15),
      end: addCalendarDays(todayIst, -15),
      days: 1,
      reason: 'Seasonal fever & rest',
      status: ApprovalStatus.APPROVED,
      approverId: plantMgr.userId,
    },
    {
      id: 'seed_leave_08',
      employeeId: vikram.id,
      leaveCode: LeaveCode.CL,
      start: addCalendarDays(todayIst, -9),
      end: addCalendarDays(todayIst, -8),
      days: 2,
      reason: 'Quarter-end dealer stock reconciliation rush',
      status: ApprovalStatus.REJECTED,
      approverId: salesMgr.userId,
      rejectionReason: 'High dispatch load during month-end',
    },
  ];

  for (const l of leaves) {
    await prisma.leaveRequest.upsert({
      where: { id: l.id },
      update: {},
      create: {
        id: l.id,
        employeeId: l.employeeId,
        leaveCode: l.leaveCode,
        startDate: parseCalendarDate(l.start),
        endDate: parseCalendarDate(l.end),
        totalDays: l.days,
        sandwichDays: 0,
        reason: l.reason,
        status: l.status,
        approverId: l.approverId,
        rejectionReason: l.rejectionReason ?? null,
        reviewedAt: l.approverId ? now : null,
      },
    });
  }

  // ==========================================
  // 9. SHIFT ROSTER (7 DAYS) & SHIFT SWAPS
  // ==========================================
  const shiftRosterRows: Array<{
    employeeId: string;
    shiftTemplateId: string | null;
    rosterDate: Date;
    isWeeklyOff: boolean;
    assignedById: string;
  }> = [];

  for (let empIdx = 0; empIdx < allSeeded.length; empIdx++) {
    const emp = allSeeded[empIdx]!;
    const isFactory = emp.workerCategory === WorkerCategory.FACTORY_SHIFT;
    const tplId = isFactory
      ? empIdx % 3 === 0
        ? shiftB.id
        : empIdx % 5 === 0
          ? shiftC.id
          : shiftA.id
      : shiftGen.id;

    for (let offset = 0; offset < 7; offset++) {
      const rDate = addCalendarDays(todayIst, offset);
      const dt = parseCalendarDate(rDate);
      const isWeeklyOff = dt.getUTCDay() === 0;
      shiftRosterRows.push({
        employeeId: emp.id,
        shiftTemplateId: isWeeklyOff ? null : tplId,
        rosterDate: dt,
        isWeeklyOff,
        assignedById: superAdmin.userId,
      });
    }
  }

  await prisma.shiftRoster.createMany({ data: shiftRosterRows, skipDuplicates: true });
  console.log('[3/6] Shift rosters seeded. Seeding swaps & payroll runs...');

  const swaps = [
    {
      id: 'seed_swap_01',
      requesterId: ramesh.id,
      targetEmployeeId: sourav.id,
      date: addCalendarDays(todayIst, 2),
      reason: 'Need Morning Shift A swap to attend morning school meeting',
      status: ApprovalStatus.PENDING,
      reviewerId: null,
    },
    {
      id: 'seed_swap_02',
      requesterId: priya.id,
      targetEmployeeId: vikram.id,
      date: addCalendarDays(todayIst, 4),
      reason: 'Swapping field route coverage for Siliguri-Kolkata dispatch',
      status: ApprovalStatus.PENDING,
      reviewerId: null,
    },
    {
      id: 'seed_swap_03',
      requesterId: sourav.id,
      targetEmployeeId: moumita.id,
      date: addCalendarDays(todayIst, -3),
      reason: 'Covered QC shift during inventory audit',
      status: ApprovalStatus.APPROVED,
      reviewerId: plantMgr.userId,
    },
  ];

  for (const sw of swaps) {
    await prisma.shiftSwapRequest.upsert({
      where: { id: sw.id },
      update: {},
      create: {
        id: sw.id,
        requesterId: sw.requesterId,
        targetEmployeeId: sw.targetEmployeeId,
        rosterDate: parseCalendarDate(sw.date),
        reason: sw.reason,
        status: sw.status,
        reviewerId: sw.reviewerId,
        reviewedAt: sw.reviewerId ? now : null,
      },
    });
  }

  // ==========================================
  // 10. PAYROLL RUNS & LOCKED PAYSLIPS (PREV 2 MONTHS PAID + CURRENT REVIEW)
  // ==========================================
  const runSpecs = [
    { year: prev2.year, month: prev2.month, status: PayrollRunStatus.PAID, utr: 'HDFCNEFT2610004812' },
    { year: prev1.year, month: prev1.month, status: PayrollRunStatus.PAID, utr: 'HDFCNEFT2611007934' },
    { year: currentYear, month: currentMonth, status: PayrollRunStatus.REVIEW, utr: null },
  ];

  for (const spec of runSpecs) {
    const calDays = daysInMonth(spec.year, spec.month);
    const computedRows: Array<{
      emp: SeededEmp;
      computed: ReturnType<typeof computeEmployeePayslip>;
    }> = [];

    let totalGross = 0n;
    let totalDed = 0n;
    let totalNet = 0n;
    let totalEmpPf = 0n;
    let totalEmpEsi = 0n;

    for (let idx = 0; idx < allSeeded.length; idx++) {
      const emp = allSeeded[idx]!;
      const lopDays = idx % 4 === 0 ? 1 : 0;
      const paidLeaveDays = idx % 3 === 0 ? 1 : 0;
      const presentDays = Math.max(0, calDays - lopDays - paidLeaveDays);
      const otMins = emp.isOvertimeEligible ? 480 : 0;

      const computed = computeEmployeePayslip({
        employeeId: emp.id,
        year: spec.year,
        month: spec.month,
        stateCode: 'WB',
        joiningDate: emp.joiningDate,
        exitDate: null,
        presentDays,
        paidLeaveDays,
        lopDays,
        overtimeMinutes: otMins,
        overtimeMultiplier: 2.0,
        isOvertimeEligible: emp.isOvertimeEligible,
        isPfApplicable: true,
        isPfCappedAt15k: true,
        isEpsEligible: true,
        isEsicApplicable: emp.monthlyCtcPaise <= rupeesToPaise(21000),
        esicContributionPeriodLocked: false,
        isPtApplicable: true,
        taxRegime: 'NEW',
        ytdTaxableIncomePaise: 0,
        ytdTdsDeductedPaise: 0,
        segments: [
          {
            effectiveFromDay: 1,
            effectiveToDay: calDays,
            payableDaysInSegment: presentDays + paidLeaveDays,
            basicPaise: emp.basicPaise,
            hraPaise: emp.hraPaise,
            conveyancePaise: emp.conveyancePaise,
            medicalAllowancePaise: 0,
            specialAllowancePaise: emp.specialAllowancePaise,
            fixedIncentivePaise: 0,
            overtimeHourlyRatePaise: null,
          },
        ],
      });

      totalGross += BigInt(computed.grossEarnedPaise);
      totalDed += BigInt(computed.totalDeductionsPaise);
      totalNet += BigInt(computed.netPayPaise);
      totalEmpPf += BigInt(computed.epfEmployerPaise + computed.epsEmployerPaise);
      totalEmpEsi += BigInt(computed.esicEmployerPaise);
      computedRows.push({ emp, computed });
    }

    const isLockedOrPaid = spec.status === PayrollRunStatus.PAID;
    const run = await prisma.payrollRun.upsert({
      where: { year_month: { year: spec.year, month: spec.month } },
      update: {},
      create: {
        year: spec.year,
        month: spec.month,
        status: spec.status,
        totalEmployees: computedRows.length,
        totalGrossPaise: totalGross,
        totalDeductionsPaise: totalDed,
        totalNetPayPaise: totalNet,
        totalEmployerPfPaise: totalEmpPf,
        totalEmployerEsiPaise: totalEmpEsi,
        initiatedById: hrAdmin1.userId,
        lockedById: isLockedOrPaid ? hrAdmin1.userId : null,
        lockedAt: isLockedOrPaid ? now : null,
        paidAt: spec.status === PayrollRunStatus.PAID ? now : null,
      },
    });

    await prisma.payslip.createMany({
      data: computedRows.map(({ emp, computed }) => {
        const { uncoveredShortfallPaise: _skip, ...fields } = computed;
        return {
          payrollRunId: run.id,
          employeeId: emp.id,
          year: spec.year,
          month: spec.month,
          ...fields,
          paymentStatus: spec.status === PayrollRunStatus.PAID ? 'PAID' : 'PENDING',
          paymentReference: spec.utr,
          paidDate: spec.status === PayrollRunStatus.PAID ? now : null,
          snapshotJson: {
            employeeCode: emp.employeeCode,
            fullName: `${emp.firstName} ${emp.lastName}`,
            panNumber: emp.panNumber,
            uanNumber: emp.uanNumber,
            esicNumber: emp.esicNumber,
            bankAccountNumber: emp.bankAccountNumber,
            bankIfsc: emp.bankIfsc,
          },
        };
      }),
      skipDuplicates: true,
    });
  }
  console.log('[4/6] Payroll & payslips seeded. Seeding KPIs, evaluations & tasks...');

  // ==========================================
  // 11. KPI TEMPLATES, ASSIGNMENTS, EVALUATIONS & RECOGNITIONS
  // ==========================================
  const kpiTemplates = [
    {
      id: 'seed_kpitpl_01',
      title: 'Zero-Defect Production Output',
      description: 'Daily units packed meeting QA tolerance',
      departmentId: deptProd.id,
      defaultWeight: 60,
      metricUnit: 'units/day',
      targetValue: 500,
    },
    {
      id: 'seed_kpitpl_02',
      title: 'Attendance & Shift Punctuality',
      description: 'On-time biometric or GPS check-ins',
      departmentId: null,
      defaultWeight: 40,
      metricUnit: '%',
      targetValue: 96,
    },
    {
      id: 'seed_kpitpl_03',
      title: 'Monthly Trading Revenue Target',
      description: 'B2B wholesale order value closed',
      departmentId: deptSales.id,
      defaultWeight: 60,
      metricUnit: 'INR Lakhs',
      targetValue: 18,
    },
    {
      id: 'seed_kpitpl_04',
      title: 'Payroll & Compliance SLA',
      description: 'On-time salary processing and PF/ESIC filing',
      departmentId: deptHr.id,
      defaultWeight: 60,
      metricUnit: '%',
      targetValue: 100,
    },
  ];

  for (const kt of kpiTemplates) {
    await prisma.kpiTemplate.upsert({
      where: { id: kt.id },
      update: {},
      create: kt,
    });
  }

  for (const emp of allSeeded) {
    const isSales = emp.departmentId === deptSales.id;
    const isHrDept = emp.departmentId === deptHr.id;
    const primaryTitle = isSales
      ? 'Monthly Wholesale Sales Target (Lakhs)'
      : isHrDept
        ? 'Compliance & Onboarding Turnaround (%)'
        : 'Production & SLA Quality Target (%)';
    const primaryTarget = isSales ? 18 : 98;
    const primaryAchieved = isSales ? 16.5 : 96;

    await prisma.kpiAssignment.upsert({
      where: { id: `seed_kpi1_${emp.employeeCode}` },
      update: {},
      create: {
        id: `seed_kpi1_${emp.employeeCode}`,
        employeeId: emp.id,
        cycleYear: currentYear,
        cycleMonth: currentMonth,
        title: primaryTitle,
        weightPercent: 60,
        targetValue: primaryTarget,
        achievedValue: primaryAchieved,
        selfScore: 4.4,
        managerScore: emp.role === Role.SUPER_ADMIN ? null : 4.5,
      },
    });

    await prisma.kpiAssignment.upsert({
      where: { id: `seed_kpi2_${emp.employeeCode}` },
      update: {},
      create: {
        id: `seed_kpi2_${emp.employeeCode}`,
        employeeId: emp.id,
        cycleYear: currentYear,
        cycleMonth: currentMonth,
        title: 'Shift Punctuality & Attendance Compliance (%)',
        weightPercent: 40,
        targetValue: 95,
        achievedValue: 96,
        selfScore: 4.6,
        managerScore: emp.role === Role.SUPER_ADMIN ? null : 4.6,
      },
    });

    if (emp.role !== Role.SUPER_ADMIN) {
      await prisma.performanceEvaluation.upsert({
        where: {
          employeeId_cycleYear_cycleMonth: {
            employeeId: emp.id,
            cycleYear: prev1.year,
            cycleMonth: prev1.month,
          },
        },
        update: {},
        create: {
          employeeId: emp.id,
          evaluatorId: superAdmin.userId,
          cycleYear: prev1.year,
          cycleMonth: prev1.month,
          overallRating: 4.4,
          taskScore: 92,
          attendanceScore: 96,
          feedback: 'Consistent execution, strong team ownership, and reliable attendance.',
          status: emp.employeeCode === 'SKC-2026-0004' ? 'SUBMITTED' : 'ACKNOWLEDGED',
          acknowledgedAt: emp.employeeCode === 'SKC-2026-0004' ? null : now,
        },
      });
    }
  }

  const recognitions = [
    {
      id: 'seed_recog_01',
      employeeId: ramesh.id,
      awardedById: plantMgr.userId,
      badgeTitle: 'Zero-Late Champion',
      note: '100% punctual Morning Shift A check-ins & machine maintenance.',
    },
    {
      id: 'seed_recog_02',
      employeeId: priya.id,
      awardedById: salesMgr.userId,
      badgeTitle: 'Top Revenue Closer',
      note: 'Closed ₹21.4L B2B wholesale orders across 14 new retailers.',
    },
    {
      id: 'seed_recog_03',
      employeeId: sourav.id,
      awardedById: plantMgr.userId,
      badgeTitle: 'Safety & QA Star',
      note: 'Zero customer batch rejections across 3 consecutive dispatch cycles.',
    },
    {
      id: 'seed_recog_04',
      employeeId: hrAdmin1.id,
      awardedById: superAdmin.userId,
      badgeTitle: 'Compliance Excellence',
      note: '100% on-time statutory EPF, ESIC, and PT reconciliation.',
    },
    {
      id: 'seed_recog_05',
      employeeId: neha.id,
      awardedById: acctsMgr.userId,
      badgeTitle: 'Audit Zero-Error',
      note: 'Completed monthly GST & vendor ledger audit 2 days ahead of schedule.',
    },
  ];

  for (const r of recognitions) {
    await prisma.employeeRecognition.upsert({
      where: { id: r.id },
      update: {},
      create: {
        id: r.id,
        employeeId: r.employeeId,
        awardedById: r.awardedById,
        badgeTitle: r.badgeTitle,
        note: r.note,
        month: currentMonth,
        year: currentYear,
      },
    });
  }

  // ==========================================
  // 12. TASKS & COMMENTS (EVERY DEPARTMENT)
  // ==========================================
  const tasks = [
    {
      id: 'seed_task_01',
      title: 'Calibrate Packaging Line B Sealer',
      description: 'Inspect thermal sealers and record pressure gauge logs.',
      deptId: deptProd.id,
      assigneeId: ramesh.id,
      creatorId: plantMgr.id,
      priority: TaskPriority.URGENT,
      status: TaskStatus.IN_PROGRESS,
      progress: 60,
      dueOffset: 1,
    },
    {
      id: 'seed_task_02',
      title: 'Batch #408 Moisture & Weight QA Audit',
      description: 'Verify sample weights across 50 cartons before dispatch.',
      deptId: deptProd.id,
      assigneeId: sourav.id,
      creatorId: plantMgr.id,
      priority: TaskPriority.HIGH,
      status: TaskStatus.TODO,
      progress: 0,
      dueOffset: 2,
    },
    {
      id: 'seed_task_03',
      title: 'Follow up with Burdwan & Asansol Distributors',
      description: 'Confirm festive quarter stocking commitments.',
      deptId: deptSales.id,
      assigneeId: priya.id,
      creatorId: salesMgr.id,
      priority: TaskPriority.HIGH,
      status: TaskStatus.IN_PROGRESS,
      progress: 50,
      dueOffset: 2,
    },
    {
      id: 'seed_task_04',
      title: 'Siliguri Hub Cold-Storage Inventory Check',
      description: 'Update bin cards and sync dispatch manifest.',
      deptId: deptSales.id,
      assigneeId: vikram.id,
      creatorId: salesMgr.id,
      priority: TaskPriority.MEDIUM,
      status: TaskStatus.TODO,
      progress: 0,
      dueOffset: 3,
    },
    {
      id: 'seed_task_05',
      title: 'Prepare Monthly GSTR-1 & TDS Challan Summary',
      description: 'Cross-check vendor invoices before CA review.',
      deptId: deptAccts.id,
      assigneeId: neha.id,
      creatorId: acctsMgr.id,
      priority: TaskPriority.URGENT,
      status: TaskStatus.IN_PROGRESS,
      progress: 75,
      dueOffset: 1,
    },
    {
      id: 'seed_task_06',
      title: 'Howrah Plant Pallet Dispatch Manifest',
      description: 'Verify 12 outward challans for North Bengal transport.',
      deptId: deptLog.id,
      assigneeId: moumita.id,
      creatorId: acctsMgr.id,
      priority: TaskPriority.MEDIUM,
      status: TaskStatus.COMPLETED,
      progress: 100,
      dueOffset: -1,
    },
    {
      id: 'seed_task_07',
      title: 'Verify New Joiner Aadhaar & Bank KYC Docs',
      description: 'Audit uploaded passbooks before payroll lock.',
      deptId: deptHr.id,
      assigneeId: hrAdmin2.id,
      creatorId: hrAdmin1.id,
      priority: TaskPriority.HIGH,
      status: TaskStatus.TODO,
      progress: 0,
      dueOffset: 2,
    },
    {
      id: 'seed_task_08',
      title: 'Publish Annual Holiday & Shift Policy Circular',
      description: 'Distribute approved holiday list to plant notice boards.',
      deptId: deptHr.id,
      assigneeId: hrAdmin1.id,
      creatorId: superAdmin.id,
      priority: TaskPriority.MEDIUM,
      status: TaskStatus.COMPLETED,
      progress: 100,
      dueOffset: -2,
    },
    {
      id: 'seed_task_09',
      title: 'Approve Q4 Overtime & Shift Allowance Budget',
      description: 'Sign off plant overtime threshold projection.',
      deptId: deptProd.id,
      assigneeId: plantMgr.id,
      creatorId: superAdmin.id,
      priority: TaskPriority.HIGH,
      status: TaskStatus.IN_PROGRESS,
      progress: 40,
      dueOffset: 3,
    },
    {
      id: 'seed_task_10',
      title: 'Submit North Bengal Dealer Margin Proposal',
      description: 'Compile Q1 trade scheme slabs for approval.',
      deptId: deptSales.id,
      assigneeId: salesMgr.id,
      creatorId: superAdmin.id,
      priority: TaskPriority.MEDIUM,
      status: TaskStatus.TODO,
      progress: 0,
      dueOffset: 4,
    },
  ];

  for (const t of tasks) {
    await prisma.task.upsert({
      where: { id: t.id },
      update: {},
      create: {
        id: t.id,
        title: t.title,
        description: t.description,
        departmentId: t.deptId,
        assigneeId: t.assigneeId,
        createdById: t.creatorId,
        priority: t.priority,
        status: t.status,
        dueDate: istTime(addCalendarDays(todayIst, t.dueOffset), '18:00'),
        progressPct: t.progress,
        completedAt: t.status === TaskStatus.COMPLETED ? now : null,
      },
    });
  }

  await prisma.taskComment.upsert({
    where: { id: 'seed_tcmt_01' },
    update: {},
    create: {
      id: 'seed_tcmt_01',
      taskId: 'seed_task_01',
      authorId: ramesh.id,
      body: 'Line B roller tension adjusted; running test batch now.',
    },
  });

  // ==========================================
  // 13. RECRUITMENT JOBS & CANDIDATES (ALL STAGES)
  // ==========================================
  const job1 = await prisma.jobPosting.upsert({
    where: { id: 'seed_job_01' },
    update: {},
    create: {
      id: 'seed_job_01',
      title: 'Packaging Line Operator (Shift A/B)',
      departmentId: deptProd.id,
      designationId: desigOperator.id,
      locationId: plant1.id,
      openingsCount: 3,
      salaryMinPaise: rupeesToPaise(16500),
      salaryMaxPaise: rupeesToPaise(21000),
      description: 'Operate automated pouch sealing & carton packaging line at Howrah Plant 1.',
      status: 'OPEN',
      createdById: hrAdmin1.userId,
    },
  });

  const job2 = await prisma.jobPosting.upsert({
    where: { id: 'seed_job_02' },
    update: {},
    create: {
      id: 'seed_job_02',
      title: 'Area Sales Executive - South Bengal',
      departmentId: deptSales.id,
      designationId: desigSalesExec.id,
      locationId: headOffice.id,
      openingsCount: 2,
      salaryMinPaise: rupeesToPaise(24000),
      salaryMaxPaise: rupeesToPaise(32000),
      description: 'Manage wholesale distributor relationships across Howrah, Hooghly & Nadia.',
      status: 'OPEN',
      createdById: hrAdmin1.userId,
    },
  });

  const job3 = await prisma.jobPosting.upsert({
    where: { id: 'seed_job_03' },
    update: {},
    create: {
      id: 'seed_job_03',
      title: 'Junior Accountant (Tally & GST)',
      departmentId: deptAccts.id,
      designationId: desigAccountant.id,
      locationId: headOffice.id,
      openingsCount: 1,
      salaryMinPaise: rupeesToPaise(26000),
      salaryMaxPaise: rupeesToPaise(34000),
      description: 'Handle daily voucher entry, bank reconciliation, and GST returns.',
      status: 'OPEN',
      createdById: superAdmin.userId,
    },
  });

  const candidates = [
    {
      id: 'seed_cand_01',
      jobPostingId: job1.id,
      fullName: 'Arjun Mahato',
      phone: '+919874001001',
      email: 'arjun.mahato@example.in',
      exp: 3.5,
      expectedPaise: rupeesToPaise(18500),
      stage: CandidateStage.HIRED,
      score: 4.6,
      notes: 'Strong machine troubleshooting test on Floor A.',
    },
    {
      id: 'seed_cand_02',
      jobPostingId: job2.id,
      fullName: 'Sayan Chakraborty',
      phone: '+919874001002',
      email: 'sayan.c@example.in',
      exp: 4.0,
      expectedPaise: rupeesToPaise(28000),
      stage: CandidateStage.HIRED,
      score: 4.7,
      notes: 'Experienced in FMCG wholesale trade across South Bengal.',
    },
    {
      id: 'seed_cand_03',
      jobPostingId: job1.id,
      fullName: 'Bikash Halder',
      phone: '+919874001003',
      email: 'bikash.h@example.in',
      exp: 2.0,
      expectedPaise: rupeesToPaise(17500),
      stage: CandidateStage.INTERVIEWED,
      score: 4.1,
      notes: 'Good mechanical aptitude; final plant walk scheduled.',
    },
    {
      id: 'seed_cand_04',
      jobPostingId: job2.id,
      fullName: 'Tania Dutta',
      phone: '+919874001004',
      email: 'tania.d@example.in',
      exp: 2.5,
      expectedPaise: rupeesToPaise(26000),
      stage: CandidateStage.SHORTLISTED,
      score: null,
      notes: 'Shortlisted by Debashis Roy for trade interview.',
    },
    {
      id: 'seed_cand_05',
      jobPostingId: job3.id,
      fullName: 'Rohan Banerjee',
      phone: '+919874001005',
      email: 'rohan.b@example.in',
      exp: 1.5,
      expectedPaise: rupeesToPaise(27000),
      stage: CandidateStage.APPLIED,
      score: null,
      notes: 'B.Com Honours + Tally Prime certified.',
    },
    {
      id: 'seed_cand_06',
      jobPostingId: job1.id,
      fullName: 'Pintu Naskar',
      phone: '+919874001006',
      email: null,
      exp: 0.5,
      expectedPaise: rupeesToPaise(19000),
      stage: CandidateStage.REJECTED,
      score: 2.4,
      notes: 'Lacks shift flexibility for rotational schedule.',
    },
  ];

  for (const c of candidates) {
    await prisma.candidateApplication.upsert({
      where: { id: c.id },
      update: {},
      create: {
        id: c.id,
        jobPostingId: c.jobPostingId,
        fullName: c.fullName,
        phone: c.phone,
        email: c.email,
        resumeStorageKey: `orgs/sukhochaya/resume/${c.id}.pdf`,
        experienceYears: c.exp,
        expectedSalaryPaise: c.expectedPaise,
        stage: c.stage,
        evaluationScore: c.score,
        evaluationNotes: c.notes,
      },
    });
  }

  // ==========================================
  // 14. ESS HELPDESK REQUESTS & KYC DOCUMENTS
  // ==========================================
  const essList = [
    {
      id: 'seed_ess_01',
      employeeId: ramesh.id,
      category: 'SALARY_CERT',
      subject: 'Need salary certificate for SBI two-wheeler loan',
      status: 'OPEN',
      resolvedById: null,
      note: null,
    },
    {
      id: 'seed_ess_02',
      employeeId: priya.id,
      category: 'ADVANCE',
      subject: 'Travel advance ₹8,000 for 5-day North Bengal dealer tour',
      status: 'OPEN',
      resolvedById: null,
      note: null,
    },
    {
      id: 'seed_ess_03',
      employeeId: sourav.id,
      category: 'UNIFORM',
      subject: 'Requesting 2 new safety aprons and steel-toe shoes (Size 8)',
      status: 'IN_PROGRESS',
      resolvedById: hrAdmin1.userId,
      note: 'Store indent raised; pickup by Friday.',
    },
    {
      id: 'seed_ess_04',
      employeeId: plantMgr.id,
      category: 'SALARY_CERT',
      subject: 'Form 16 / YTD tax summary for housing loan renewal',
      status: 'OPEN',
      resolvedById: null,
      note: null,
    },
    {
      id: 'seed_ess_05',
      employeeId: neha.id,
      category: 'PROFILE_UPDATE',
      subject: 'Update emergency contact phone number in HR records',
      status: 'RESOLVED',
      resolvedById: hrAdmin1.userId,
      note: 'Emergency contact updated and verified in employee profile.',
    },
    {
      id: 'seed_ess_06',
      employeeId: hrAdmin1.id,
      category: 'ADVANCE',
      subject: 'Reimbursement approval for Howrah labor camp medical kit',
      status: 'OPEN',
      resolvedById: null,
      note: null,
    },
  ];

  for (const e of essList) {
    await prisma.essRequest.upsert({
      where: { id: e.id },
      update: {},
      create: {
        id: e.id,
        employeeId: e.employeeId,
        category: e.category,
        subject: e.subject,
        status: e.status,
        resolvedById: e.resolvedById,
        resolutionNote: e.note,
      },
    });
  }

  const docs = [
    {
      id: 'seed_doc_01',
      employeeId: ramesh.id,
      docType: 'AADHAAR',
      fileName: 'ramesh_aadhaar_kyc.pdf',
      verified: true,
    },
    {
      id: 'seed_doc_02',
      employeeId: ramesh.id,
      docType: 'BANK_PASSBOOK',
      fileName: 'ramesh_sbi_passbook.jpg',
      verified: false,
    },
    {
      id: 'seed_doc_03',
      employeeId: priya.id,
      docType: 'PAN',
      fileName: 'priya_pan_card.pdf',
      verified: true,
    },
    {
      id: 'seed_doc_04',
      employeeId: sourav.id,
      docType: 'OFFER_LETTER',
      fileName: 'sourav_signed_offer.pdf',
      verified: false,
    },
  ];

  for (const d of docs) {
    await prisma.employeeDocument.upsert({
      where: { id: d.id },
      update: {},
      create: {
        id: d.id,
        employeeId: d.employeeId,
        docType: d.docType,
        fileName: d.fileName,
        storageKey: `orgs/sukhochaya/employee_doc/${d.employeeId}/${d.fileName}`,
        mimeType: d.fileName.endsWith('.jpg') ? 'image/jpeg' : 'application/pdf',
        sizeBytes: 245760,
        isVerified: d.verified,
        verifiedById: d.verified ? hrAdmin1.userId : null,
        verifiedAt: d.verified ? now : null,
      },
    });
  }

  // ==========================================
  // 15. ANNOUNCEMENTS, NOTIFICATIONS & AUDIT LOGS
  // ==========================================
  const announcements = [
    {
      id: 'seed_ann_01',
      title: 'Annual Safety & Biometric Punctuality Policy 2026',
      body: 'All Plant 1 shift staff must wear safety footwear on Line A & B and complete biometric out-punches before leaving premises.',
      category: 'HR_CIRCULAR',
      requireAck: true,
    },
    {
      id: 'seed_ann_02',
      title: 'Year-End Holiday Schedule & Payroll Cut-off Notice',
      body: 'Submit all attendance correction requests before the 27th of each month so monthly payroll locks on time.',
      category: 'ANNOUNCEMENT',
      requireAck: true,
    },
    {
      id: 'seed_ann_03',
      title: 'Christmas Holiday & Year-End Townhall',
      body: 'Sukhochaya offices & Plant 1 will observe a company holiday on 25 Dec. Year-end recognition awards at 4 PM on 24 Dec.',
      category: 'EVENT',
      requireAck: false,
    },
  ];

  for (const a of announcements) {
    await prisma.announcement.upsert({
      where: { id: a.id },
      update: {},
      create: {
        id: a.id,
        title: a.title,
        body: a.body,
        category: a.category,
        requireAck: a.requireAck,
        publishedById: hrAdmin1.userId,
      },
    });
  }

  console.log('[5/6] Recruitment, ESS & docs ready. Seeding notifications & audit logs...');
  const notifRows = allSeeded.flatMap((emp) => [
    {
      id: `seed_notif_pay_${emp.employeeCode}`,
      userId: emp.userId,
      type: 'PAYROLL',
      title: `Payslip Released (${String(prev1.month).padStart(2, '0')}/${prev1.year})`,
      body: 'Your monthly statutory payslip is ready to view and download in PDF.',
      deepLink: '/(tabs)/payroll',
      isRead: false,
    },
    {
      id: `seed_notif_circ_${emp.employeeCode}`,
      userId: emp.userId,
      type: 'CIRCULAR',
      title: 'Action required: Safety & Punctuality Policy 2026',
      body: 'Please read and acknowledge the latest HR circular in your Inbox.',
      deepLink: '/modules/inbox',
      isRead: false,
    },
  ]);
  await prisma.notification.createMany({ data: notifRows, skipDuplicates: true });

  const auditEvents = [
    {
      id: 'seed_audit_01',
      actorUserId: hrAdmin1.userId,
      action: 'PAYROLL_RUN_LOCKED',
      entityType: 'PAYROLL_RUN',
      entityId: `${prev1.year}-${String(prev1.month).padStart(2, '0')}`,
      afterJson: { employeesProcessed: allSeeded.length, status: 'PAID' },
    },
    {
      id: 'seed_audit_02',
      actorUserId: superAdmin.userId,
      action: 'BIOMETRIC_DEVICE_REGISTERED',
      entityType: 'BIOMETRIC_DEVICE',
      entityId: devPlant.id,
      afterJson: { deviceCode: 'BIO-HOWRAH-01', location: 'HOWRAH-P1' },
    },
    {
      id: 'seed_audit_03',
      actorUserId: plantMgr.userId,
      action: 'LEAVE_APPROVED',
      entityType: 'LEAVE_REQUEST',
      entityId: 'seed_leave_07',
      afterJson: { employeeCode: 'SKC-2026-0004', leaveCode: 'SL', days: 1 },
    },
    {
      id: 'seed_audit_04',
      actorUserId: superAdmin.userId,
      action: 'PERFORMANCE_EVALUATION_SUBMITTED',
      entityType: 'EMPLOYEE',
      entityId: ramesh.id,
      afterJson: { overallRating: 4.4, cycle: `${prev1.month}/${prev1.year}` },
    },
    {
      id: 'seed_audit_05',
      actorUserId: hrAdmin1.userId,
      action: 'ESS_REQUEST_RESOLVED',
      entityType: 'ESS_REQUEST',
      entityId: 'seed_ess_05',
      afterJson: { employeeCode: 'SKC-2026-0012', status: 'RESOLVED' },
    },
  ];

  for (const au of auditEvents) {
    await prisma.auditLog.upsert({
      where: { id: au.id },
      update: {},
      create: au,
    });
  }

  console.log(`Seed completed successfully (${allSeeded.length} employees, full demo dataset).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
