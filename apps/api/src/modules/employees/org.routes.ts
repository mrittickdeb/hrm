import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { Role } from '@sukhochaya/shared';
import { z } from 'zod';
import { requireRoles } from '../../plugins/auth.js';
import { badRequest } from '../../utils/errors.js';

export interface OrgMetadataStore {
  getMetadata(): Promise<{
    departments: Array<{ id: string; code: string; name: string }>;
    designations: Array<{ id: string; title: string; level: number }>;
    locations: Array<{ id: string; code: string; name: string; stateCode: string }>;
  }>;
  createDepartment(input: { code: string; name: string }): Promise<{ id: string; code: string; name: string }>;
}

export class PrismaOrgMetadataStore implements OrgMetadataStore {
  constructor(private readonly prisma: PrismaClient) {}

  async getMetadata() {
    const [departments, designations, locations] = await Promise.all([
      this.prisma.department.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.designation.findMany({
        select: { id: true, title: true, level: true },
        orderBy: { level: 'asc' },
      }),
      this.prisma.location.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true, stateCode: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return { departments, designations, locations };
  }

  async createDepartment(input: { code: string; name: string }) {
    const d = await this.prisma.department.create({ data: input });
    return { id: d.id, code: d.code, name: d.name };
  }
}

export class InMemoryOrgMetadataStore implements OrgMetadataStore {
  public readonly departments = [
    { id: 'dept_prod', code: 'PROD', name: 'Production & Packaging' },
    { id: 'dept_sales', code: 'SALES', name: 'Trading & Sales' },
    { id: 'dept_hr', code: 'HR', name: 'Human Resources & Admin' },
  ];
  public readonly designations = [
    { id: 'desig_op', title: 'Machine Operator', level: 1 },
    { id: 'desig_sales', title: 'Sales Executive', level: 2 },
    { id: 'desig_sup', title: 'Plant Supervisor', level: 3 },
    { id: 'desig_hr', title: 'HR Manager', level: 4 },
  ];
  public readonly locations = [
    { id: 'loc_plant1', code: 'HOWRAH-P1', name: 'Sukhochaya Plant 1 - Howrah', stateCode: 'WB' },
    { id: 'loc_ho', code: 'KOL-HO', name: 'Sukhochaya Head Office - Kolkata', stateCode: 'WB' },
  ];

  async getMetadata() {
    return {
      departments: [...this.departments],
      designations: [...this.designations],
      locations: [...this.locations],
    };
  }

  async createDepartment(input: { code: string; name: string }) {
    const rec = { id: `dept_${input.code.toLowerCase()}`, ...input };
    this.departments.push(rec);
    return rec;
  }
}

const CreateDeptSchema = z.object({
  code: z.string().trim().min(2).max(20).toUpperCase(),
  name: z.string().trim().min(2).max(80),
});

export function registerOrgRoutes(
  app: FastifyInstance,
  deps: {
    orgStore: OrgMetadataStore;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  app.get('/org/metadata', { preHandler: [deps.authenticate] }, async (request, reply) => {
    const data = await deps.orgStore.getMetadata();
    return reply.send({ success: true, data, requestId: request.requestId });
  });

  app.post(
    '/org/departments',
    { preHandler: [deps.authenticate, requireRoles(Role.HR_ADMIN, Role.SUPER_ADMIN)] },
    async (request, reply) => {
      const parsed = CreateDeptSchema.safeParse(request.body);
      if (!parsed.success) throw badRequest('Invalid department payload');
      const created = await deps.orgStore.createDepartment(parsed.data);
      return reply.code(201).send({ success: true, data: created, requestId: request.requestId });
    },
  );
}
