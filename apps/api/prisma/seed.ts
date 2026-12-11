import { PrismaClient, Role, WorkerCategory, EmploymentStatus, LeaveCode } from '@prisma/client';
import { rupeesToPaise } from '@sukhochaya/shared';
import { hashSecret } from '../src/utils/crypto.js';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Sukhochaya Trading Pvt. Ltd. HRMS database...');

  // 1. Locations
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
      geofenceRadius: 120,
      stateCode: 'WB',
    },
  });

  // 2. Departments & Designations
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
  const desigPlantMgr = await prisma.designation.upsert({
    where: { title: 'Plant Supervisor' },
    update: {},
    create: { title: 'Plant Supervisor', level: 3 },
  });
  const desigOperator = await prisma.designation.upsert({
    where: { title: 'Machine Operator' },
    update: {},
    create: { title: 'Machine Operator', level: 1 },
  });
  const desigSalesExec = await prisma.designation.upsert({
    where: { title: 'Sales Executive' },
    update: {},
    create: { title: 'Sales Executive', level: 2 },
  });

  // 3. Shift Templates
  await prisma.shiftTemplate.upsert({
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

  await prisma.shiftTemplate.upsert({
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

  await prisma.shiftTemplate.upsert({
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

  // 4. Leave Policies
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

  // 5. Employee Sequence & Core Seed Users
  const currentYear = 2026;
  await prisma.employeeSequence.upsert({
    where: { year: currentYear },
    update: {},
    create: { year: currentYear, lastValue: 4 },
  });

  const defaultPassHash = await hashSecret('Sukhochaya@2026');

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
  }) {
    const user = await prisma.user.upsert({
      where: { phone: input.phone },
      update: {},
      create: {
        phone: input.phone,
        email: input.email,
        passwordHash: defaultPassHash,
        role: input.role,
        mustChangePassword: false,
      },
    });

    const emp = await prisma.employee.upsert({
      where: { employeeCode: input.code },
      update: {},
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
        joiningDate: new Date(Date.UTC(2025, 0, 1)),
        biometricUserId: input.biometricUserId ?? null,
      },
    });

    const existingSal = await prisma.salaryStructure.findFirst({ where: { employeeId: emp.id } });
    if (!existingSal) {
      const ctc = rupeesToPaise(input.monthlyCtcRupees);
      const basic = Math.round(ctc * 0.5);
      const hra = Math.round(ctc * 0.25);
      const conveyance = rupeesToPaise(1600);
      const special = Math.max(0, ctc - basic - hra - conveyance);
      await prisma.salaryStructure.create({
        data: {
          employeeId: emp.id,
          effectiveFrom: new Date(Date.UTC(2026, 0, 1)),
          monthlyCtcPaise: ctc,
          basicPaise: basic,
          hraPaise: hra,
          conveyancePaise: conveyance,
          specialAllowancePaise: special,
          createdById: user.id,
        },
      });
    }

    for (const bal of [
      { code: LeaveCode.CL, opening: 8 },
      { code: LeaveCode.SL, opening: 7 },
      { code: LeaveCode.EL, opening: 10 },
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
        },
      });
    }

    return emp;
  }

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
  });

  await seedUserEmployee({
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
  });

  const plantManager = await seedUserEmployee({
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
  });

  await seedUserEmployee({
    code: 'SKC-2026-0004',
    phone: '+919830000004',
    email: 'ramesh.das@sukhochaya.in',
    role: Role.EMPLOYEE,
    firstName: 'Ramesh',
    lastName: 'Das',
    deptId: deptProd.id,
    desigId: desigOperator.id,
    locId: plant1.id,
    managerId: plantManager.id,
    category: WorkerCategory.FACTORY_SHIFT,
    monthlyCtcRupees: 18500,
    biometricUserId: '1004',
  });

  await seedUserEmployee({
    code: 'SKC-2026-0005',
    phone: '+919830000005',
    email: 'priya.sen@sukhochaya.in',
    role: Role.EMPLOYEE,
    firstName: 'Priya',
    lastName: 'Sen',
    deptId: deptSales.id,
    desigId: desigSalesExec.id,
    locId: headOffice.id,
    managerId: superAdmin.id,
    category: WorkerCategory.FIELD_SALES,
    monthlyCtcRupees: 28000,
  });

  console.log('Seed completed successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
