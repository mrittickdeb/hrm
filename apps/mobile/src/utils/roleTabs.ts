import { Role } from '@sukhochaya/shared';

export interface RoleTabSpec {
  name: 'index' | 'attendance' | 'people' | 'payroll' | 'more';
  title: string;
  visible: boolean;
}

/**
 * Computes role-adaptive tab visibility & labels so a single mobile binary
 * serves Factory/Office Employees, Managers, and HR Admins cleanly.
 */
export function getTabsForRole(role: Role): RoleTabSpec[] {
  if (role === Role.HR_ADMIN || role === Role.SUPER_ADMIN) {
    return [
      { name: 'index', title: 'Cockpit', visible: true },
      { name: 'people', title: 'People', visible: true },
      { name: 'attendance', title: 'Time', visible: true },
      { name: 'payroll', title: 'Payroll', visible: true },
      { name: 'more', title: 'Suite', visible: true },
    ];
  }
  if (role === Role.MANAGER) {
    return [
      { name: 'index', title: 'Overview', visible: true },
      { name: 'people', title: 'Team', visible: true },
      { name: 'attendance', title: 'Approvals', visible: true },
      { name: 'payroll', title: 'My Pay', visible: true },
      { name: 'more', title: 'Me', visible: true },
    ];
  }
  return [
    { name: 'index', title: 'Home', visible: true },
    { name: 'attendance', title: 'Attendance', visible: true },
    { name: 'people', title: 'Team', visible: false },
    { name: 'payroll', title: 'Pay', visible: true },
    { name: 'more', title: 'More', visible: true },
  ];
}
