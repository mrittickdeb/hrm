import type { PrismaClient } from '@prisma/client';
import type { ScopeResolver } from './auth.js';

export class PrismaScopeResolver implements ScopeResolver {
  constructor(private readonly prisma: PrismaClient) {}

  async getSubordinateEmployeeIds(managerEmployeeId: string): Promise<string[]> {
    // Recursive CTE with depth cap (<= 10) and visited-array cycle protection
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      WITH RECURSIVE tree AS (
        SELECT id, ARRAY[id] AS path, 1 AS depth
        FROM "Employee"
        WHERE "managerId" = ${managerEmployeeId} AND "deletedAt" IS NULL
        UNION ALL
        SELECT e.id, t.path || e.id, t.depth + 1
        FROM "Employee" e
        INNER JOIN tree t ON e."managerId" = t.id
        WHERE NOT (e.id = ANY(t.path))
          AND t.depth < 10
          AND e."deletedAt" IS NULL
      )
      SELECT id FROM tree;
    `;
    return rows.map((r) => r.id);
  }
}

export class InMemoryScopeResolver implements ScopeResolver {
  private readonly edges = new Map<string, string[]>();

  setSubordinates(managerEmployeeId: string, subordinateIds: string[]) {
    this.edges.set(managerEmployeeId, subordinateIds);
  }

  async getSubordinateEmployeeIds(managerEmployeeId: string): Promise<string[]> {
    const visited = new Set<string>();
    const queue = [...(this.edges.get(managerEmployeeId) ?? [])];
    while (queue.length > 0) {
      const next = queue.shift()!;
      if (visited.has(next) || next === managerEmployeeId) continue;
      visited.add(next);
      for (const child of this.edges.get(next) ?? []) {
        if (!visited.has(child)) queue.push(child);
      }
    }
    return Array.from(visited);
  }
}
