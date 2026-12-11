import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { PresignUploadSchema, Role } from '@sukhochaya/shared';
import { z } from 'zod';
import { assertCanAccessEmployee } from '../../plugins/auth.js';
import { badRequest, forbidden } from '../../utils/errors.js';
import type { AppEnv } from '../../config/env.js';

export interface FileUrlSigner {
  getUploadUrl(params: { key: string; mimeType: string; sizeBytes: number }): Promise<string>;
  getDownloadUrl(key: string): Promise<string>;
}

export class S3FileUrlSigner implements FileUrlSigner {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(env: AppEnv) {
    this.bucket = env.S3_BUCKET;
    this.client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
      },
    });
  }

  async getUploadUrl(params: { key: string; mimeType: string; sizeBytes: number }) {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
      ContentType: params.mimeType,
      ContentLength: params.sizeBytes,
    });
    return getSignedUrl(this.client, command, { expiresIn: 300 });
  }

  async getDownloadUrl(key: string) {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
    });
    return getSignedUrl(this.client, command, { expiresIn: 300 });
  }
}

const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const DownloadQuerySchema = z.object({
  key: z.string().min(5).max(400),
});

export function registerFileRoutes(
  app: FastifyInstance,
  deps: {
    signer: FileUrlSigner;
    authenticate: (req: any, reply: any) => Promise<void>;
  },
) {
  app.post('/files/presign-upload', { preHandler: [deps.authenticate] }, async (request, reply) => {
    const parsed = PresignUploadSchema.safeParse(request.body);
    if (!parsed.success) {
      throw badRequest('Invalid file upload request', { issues: parsed.error.flatten() });
    }
    const { purpose, mimeType, sizeBytes, employeeId } = parsed.data;
    const targetEmpId = employeeId ?? request.authUser!.employeeId ?? 'unassigned';

    if (
      employeeId &&
      request.authUser!.role !== Role.HR_ADMIN &&
      request.authUser!.role !== Role.SUPER_ADMIN &&
      employeeId !== request.authUser!.employeeId
    ) {
      throw forbidden('Cannot upload files under another employee namespace');
    }

    const ext = MIME_TO_EXT[mimeType] ?? 'bin';
    const key = `orgs/sukhochaya/${purpose.toLowerCase()}/${targetEmpId}/${crypto.randomUUID()}.${ext}`;
    const uploadUrl = await deps.signer.getUploadUrl({ key, mimeType, sizeBytes });

    return reply.send({
      success: true,
      data: { key, uploadUrl, expiresInSeconds: 300 },
      requestId: request.requestId,
    });
  });

  app.get('/files/presign-download', { preHandler: [deps.authenticate] }, async (request, reply) => {
    const parsed = DownloadQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw badRequest('Invalid file key', { issues: parsed.error.flatten() });
    }
    const { key } = parsed.data;
    if (!key.startsWith('orgs/sukhochaya/') || key.includes('..')) {
      throw forbidden('Invalid object key path');
    }

    const parts = key.split('/');
    // Format: orgs/sukhochaya/<purpose>/<employeeId>/<file>
    const ownerEmpId = parts[3];
    if (
      parts[2] !== 'announcement' &&
      ownerEmpId &&
      ownerEmpId !== 'unassigned'
    ) {
      assertCanAccessEmployee(request.accessScope, ownerEmpId);
    }

    const downloadUrl = await deps.signer.getDownloadUrl(key);
    return reply.send({
      success: true,
      data: { downloadUrl, expiresInSeconds: 300 },
      requestId: request.requestId,
    });
  });
}
