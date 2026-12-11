export interface AuditEntryInput {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeJson?: unknown;
  afterJson?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuditRecord extends AuditEntryInput {
  id: string;
  createdAt: Date;
}

export interface AuditStore {
  record(entry: AuditEntryInput): Promise<void>;
  list(filters: {
    entityType?: string;
    actorUserId?: string;
    limit: number;
    cursor?: string;
  }): Promise<{ items: AuditRecord[]; nextCursor: string | null }>;
}
