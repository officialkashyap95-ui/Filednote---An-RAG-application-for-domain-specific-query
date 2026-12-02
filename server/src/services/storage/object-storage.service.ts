
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";

import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
  B2_BUCKET_NAME,
  b2Client,
} from "../../integrations/storage/b2.client.js";

const DEFAULT_URL_EXPIRATION_SECONDS = 300;

type StorageUrlOptions = {
  storageKey: string;
  expiresInSeconds?: number;
};

type UploadUrlOptions = StorageUrlOptions & {
  contentType: string;
};

type UploadStoredObjectOptions = {
  storageKey: string;
  body: Buffer;
  contentType: string;
  checksumSha256: string;
};

function validateStorageKey(storageKey: string): void {
  if (
    !storageKey ||
    !storageKey.startsWith("users/") ||
    storageKey.startsWith("/") ||
    storageKey.includes("\\") ||
    storageKey.split("/").some((part) => part === "." || part === "..")
  ) {
    throw new Error("Invalid storage key.");
  }
}

function validateExpiration(expiresInSeconds: number): void {
  if (
    !Number.isInteger(expiresInSeconds) ||
    expiresInSeconds < 1 ||
    expiresInSeconds > 3600
  ) {
    throw new Error("URL expiration must be between 1 and 3600 seconds.");
  }
}

/**
 * Uploads a document from the backend to private Backblaze B2 storage.
 */
export async function uploadStoredObject({
  storageKey,
  body,
  contentType,
  checksumSha256,
}: UploadStoredObjectOptions): Promise<void> {
  validateStorageKey(storageKey);

  if (!body.length) {
    throw new Error("Cannot upload an empty file.");
  }

  if (!contentType.trim()) {
    throw new Error("Content type is required.");
  }

  if (!/^[a-f0-9]{64}$/.test(checksumSha256)) {
    throw new Error("Invalid SHA-256 checksum.");
  }

  const command = new PutObjectCommand({
    Bucket: B2_BUCKET_NAME,
    Key: storageKey,
    Body: body,
    ContentLength: body.length,
    ContentType: contentType,
    Metadata: {
      sha256: checksumSha256,
    },
  });

  await b2Client.send(command);
}

/**
 * Generates a temporary URL that allows a client to upload
 * one object to the private Backblaze B2 bucket.
 */
export async function createUploadUrl({
  storageKey,
  contentType,
  expiresInSeconds = DEFAULT_URL_EXPIRATION_SECONDS,
}: UploadUrlOptions): Promise<string> {
  validateStorageKey(storageKey);
  validateExpiration(expiresInSeconds);

  if (!contentType.trim()) {
    throw new Error("Content type is required.");
  }

  const command = new PutObjectCommand({
    Bucket: B2_BUCKET_NAME,
    Key: storageKey,
    ContentType: contentType,
  });

  return getSignedUrl(b2Client, command, {
    expiresIn: expiresInSeconds,
  });
}

/**
 * Generates a temporary URL to download an object
 * from the private Backblaze B2 bucket.
 */
export async function createDownloadUrl({
  storageKey,
  expiresInSeconds = DEFAULT_URL_EXPIRATION_SECONDS,
}: StorageUrlOptions): Promise<string> {
  validateStorageKey(storageKey);
  validateExpiration(expiresInSeconds);

  const command = new GetObjectCommand({
    Bucket: B2_BUCKET_NAME,
    Key: storageKey,
  });

  return getSignedUrl(b2Client, command, {
    expiresIn: expiresInSeconds,
  });
}

/**
 * Checks whether an object exists and retrieves its metadata.
 */
export async function getStoredObjectMetadata(storageKey: string) {
  validateStorageKey(storageKey);

  const command = new HeadObjectCommand({
    Bucket: B2_BUCKET_NAME,
    Key: storageKey,
  });

  const result = await b2Client.send(command);

  return {
    contentLength: result.ContentLength,
    contentType: result.ContentType,
    etag: result.ETag,
    lastModified: result.LastModified,
    checksumSha256: result.Metadata?.sha256,
  };
}

/**
 * Deletes an object from the private bucket.
 */
export async function deleteStoredObject(storageKey: string): Promise<void> {
  validateStorageKey(storageKey);

  const command = new DeleteObjectCommand({
    Bucket: B2_BUCKET_NAME,
    Key: storageKey,
  });

  await b2Client.send(command);
}

/**
 * Downloads the original document from private B2 storage.
 * Returns the document as a Buffer for server-side processing.
 */
export async function downloadStoredObject(
  storageKey: string,
): Promise<Buffer> {
  validateStorageKey(storageKey);

  const command = new GetObjectCommand({
    Bucket: B2_BUCKET_NAME,
    Key: storageKey,
  });

  const result = await b2Client.send(command);

  if (!result.Body) {
    throw new Error("The stored document has no readable content.");
  }

  const fileBytes = await result.Body.transformToByteArray();

  if (fileBytes.length === 0) {
    throw new Error("The stored document is empty.");
  }

  return Buffer.from(fileBytes);
}
