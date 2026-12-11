import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://hrm:hrm_dev_password_change_in_prod@localhost:5432/sukhochaya_hrms'),
  REDIS_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32)
    .default('dev_access_secret_replace_with_64_char_random_hex_in_production_01'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32)
    .default('dev_refresh_secret_replace_with_64_char_random_hex_in_production_02'),
  AADHAAR_ENCRYPTION_KEY: z
    .string()
    .length(64)
    .default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  S3_ENDPOINT: z.string().default('http://localhost:9000'),
  S3_REGION: z.string().default('ap-south-1'),
  S3_BUCKET: z.string().default('sukhochaya-hrms-docs'),
  S3_ACCESS_KEY: z.string().default('hrm_minio'),
  S3_SECRET_KEY: z.string().default('hrm_minio_secret_change_in_prod'),
  S3_FORCE_PATH_STYLE: z
    .string()
    .transform((v) => v === 'true')
    .default('true'),
  CORS_ORIGINS: z.string().default('http://localhost:8081,http://localhost:19006'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  return EnvSchema.parse(raw);
}
