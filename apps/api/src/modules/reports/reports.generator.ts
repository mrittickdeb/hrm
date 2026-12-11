import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { formatInr, paiseToRupees } from '@sukhochaya/shared';
import type { PayslipRecord } from '../payroll/payroll.store.js';

export interface AttendanceMusterRow {
  employeeCode: string;
  fullName: string;
  presentDays: number;
  lateDays: number;
  halfDays: number;
  leaveDays: number;
  absentDays: number;
  overtimeHours: number;
}

export async function buildAttendanceMusterWorkbook(params: {
  year: number;
  month: number;
  rows: AttendanceMusterRow[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sukhochaya HRMS';
  const ws = wb.addWorksheet(`Muster ${params.year}-${String(params.month).padStart(2, '0')}`);

  ws.columns = [
    { header: 'Employee ID', key: 'employeeCode', width: 16 },
    { header: 'Employee Name', key: 'fullName', width: 26 },
    { header: 'Present', key: 'presentDays', width: 11 },
    { header: 'Late', key: 'lateDays', width: 10 },
    { header: 'Half Day', key: 'halfDays', width: 11 },
    { header: 'On Leave', key: 'leaveDays', width: 11 },
    { header: 'Absent', key: 'absentDays', width: 10 },
    { header: 'OT Hours', key: 'overtimeHours', width: 12 },
  ];

  ws.getRow(1).font = { bold: true };
  for (const r of params.rows) {
    ws.addRow(r);
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

export async function buildSalaryRegisterWorkbook(params: {
  year: number;
  month: number;
  payslips: PayslipRecord[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sukhochaya HRMS';
  const ws = wb.addWorksheet(`Salary ${params.year}-${String(params.month).padStart(2, '0')}`);

  ws.columns = [
    { header: 'Employee ID', key: 'employeeCode', width: 16 },
    { header: 'Name', key: 'fullName', width: 24 },
    { header: 'Paid Days', key: 'payableDays', width: 11 },
    { header: 'Basic (INR)', key: 'basic', width: 14 },
    { header: 'HRA (INR)', key: 'hra', width: 13 },
    { header: 'OT Pay (INR)', key: 'otPay', width: 14 },
    { header: 'Gross Earned (INR)', key: 'gross', width: 18 },
    { header: 'EPF EE (INR)', key: 'epf', width: 14 },
    { header: 'ESIC EE (INR)', key: 'esic', width: 14 },
    { header: 'PT (INR)', key: 'pt', width: 11 },
    { header: 'TDS (INR)', key: 'tds', width: 12 },
    { header: 'Net Pay (INR)', key: 'netPay', width: 16 },
  ];

  ws.getRow(1).font = { bold: true };
  let totalGross = 0;
  let totalNet = 0;

  for (const s of params.payslips) {
    totalGross += s.grossEarnedPaise;
    totalNet += s.netPayPaise;
    ws.addRow({
      employeeCode: String(s.snapshotJson.employeeCode ?? s.employeeId),
      fullName: String(s.snapshotJson.fullName ?? s.employeeId),
      payableDays: s.payableDays,
      basic: paiseToRupees(s.basicPaise),
      hra: paiseToRupees(s.hraPaise),
      otPay: paiseToRupees(s.overtimePayPaise),
      gross: paiseToRupees(s.grossEarnedPaise),
      epf: paiseToRupees(s.epfEmployeePaise),
      esic: paiseToRupees(s.esicEmployeePaise),
      pt: paiseToRupees(s.profTaxPaise),
      tds: paiseToRupees(s.tdsPaise),
      netPay: paiseToRupees(s.netPayPaise),
    });
  }

  const totalRow = ws.addRow({
    employeeCode: 'TOTAL',
    fullName: `${params.payslips.length} Employees`,
    gross: paiseToRupees(totalGross),
    netPay: paiseToRupees(totalNet),
  });
  totalRow.font = { bold: true };

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

export async function buildPayslipPdfBuffer(slip: PayslipRecord): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const empName = String(slip.snapshotJson.fullName ?? slip.employeeId);
    const empCode = String(slip.snapshotJson.employeeCode ?? slip.employeeId);

    doc.fontSize(16).text('SUKHOCHAYA TRADING PVT. LTD.', { align: 'center' });
    doc
      .fontSize(11)
      .text(`Official Salary Slip — ${String(slip.month).padStart(2, '0')}/${slip.year}`, {
        align: 'center',
      });
    doc.moveDown();

    doc.fontSize(10);
    doc.text(`Employee: ${empName} (${empCode})`);
    doc.text(
      `Paid Days: ${slip.payableDays}/${slip.calendarDays}   |   LOP Days: ${slip.lopDays}   |   OT Hours: ${slip.overtimeHours}`,
    );
    doc.moveDown();

    doc.fontSize(11).text('EARNINGS');
    doc.fontSize(10);
    doc.text(`Basic Salary: ${formatInr(slip.basicPaise)}`);
    doc.text(`HRA: ${formatInr(slip.hraPaise)}`);
    doc.text(`Conveyance: ${formatInr(slip.conveyancePaise)}`);
    doc.text(`Special Allowance: ${formatInr(slip.specialAllowancePaise)}`);
    if (slip.overtimePayPaise > 0) doc.text(`Overtime Pay: ${formatInr(slip.overtimePayPaise)}`);
    doc.text(`Gross Earnings: ${formatInr(slip.grossEarnedPaise)}`);
    doc.moveDown();

    doc.fontSize(11).text('DEDUCTIONS');
    doc.fontSize(10);
    doc.text(`EPF (Employee 12%): ${formatInr(slip.epfEmployeePaise)}`);
    doc.text(`ESIC (Employee 0.75%): ${formatInr(slip.esicEmployeePaise)}`);
    doc.text(`Professional Tax: ${formatInr(slip.profTaxPaise)}`);
    doc.text(`TDS: ${formatInr(slip.tdsPaise)}`);
    doc.text(`Total Deductions: ${formatInr(slip.totalDeductionsPaise)}`);
    doc.moveDown();

    doc.fontSize(13).text(`NET PAYABLE: ${formatInr(slip.netPayPaise)}`);
    if (slip.paymentReference) {
      doc.fontSize(9).text(`Payment Reference: ${slip.paymentReference}`);
    }

    doc.end();
  });
}

export async function buildSummaryReportPdfBuffer(params: {
  title: string;
  subtitle: string;
  lines: string[];
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(15).text('SUKHOCHAYA TRADING PVT. LTD.');
    doc.fontSize(13).text(params.title);
    doc.fontSize(10).text(params.subtitle);
    doc.moveDown();

    for (const line of params.lines) {
      doc.fontSize(10).text(line);
    }

    doc.end();
  });
}
