
import { S3Client } from "@aws-sdk/client-s3";

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

const endpoint = getRequiredEnv("B2_ENDPOINT");
const region = getRequiredEnv("B2_REGION");
const accessKeyId = getRequiredEnv("B2_ACCESS_KEY_ID");
const secretAccessKey = getRequiredEnv("B2_SECRET_ACCESS_KEY");

export const B2_BUCKET_NAME = getRequiredEnv("B2_BUCKET_NAME");

export const b2Client = new S3Client({
  endpoint,
  region,
  forcePathStyle: true,
  credentials: {
    accessKeyId,
    secretAccessKey,
  },
});
