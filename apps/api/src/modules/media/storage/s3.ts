import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { Readable } from "node:stream";
import type { GetObjectResult, PutObjectInput, StorageAdapter } from "./types.js";

export interface S3StorageConfig {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  serverSideEncryption?: "AES256";
}

function assertSafeKey(key: string): void {
  if (!key || key.includes("\0") || key.startsWith("/") || key.includes("..")) {
    throw new Error("Invalid storage key");
  }
}

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export function createS3StorageAdapter(config: S3StorageConfig): StorageAdapter {
  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  return {
    driver: "s3",
    encryptionState: config.serverSideEncryption ? "sse-s3" : "external_unverified",

    async putObject(input: PutObjectInput): Promise<void> {
      assertSafeKey(input.key);
      const body = Buffer.isBuffer(input.body)
        ? input.body
        : await streamToBuffer(input.body as Readable);
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: input.key,
          Body: body,
          ContentType: input.contentType,
          ContentLength: body.length,
          ServerSideEncryption: config.serverSideEncryption,
        }),
      );
    },

    async getObject(key: string): Promise<GetObjectResult> {
      assertSafeKey(key);
      const result = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
      return {
        body: result.Body as Readable,
        contentType: result.ContentType,
        contentLength: result.ContentLength,
        etag: result.ETag,
      };
    },

    async getObjectBuffer(key: string): Promise<Buffer> {
      const obj = await this.getObject(key);
      return streamToBuffer(obj.body as Readable);
    },

    async deleteObject(key: string): Promise<void> {
      assertSafeKey(key);
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
    },

    async exists(key: string): Promise<boolean> {
      assertSafeKey(key);
      try {
        await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
        return true;
      } catch {
        return false;
      }
    },

    async getObjectRange(key: string, start: number, end: number): Promise<GetObjectResult> {
      assertSafeKey(key);
      const result = await client.send(
        new GetObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Range: `bytes=${start}-${end}`,
        }),
      );
      return {
        body: result.Body as Readable,
        contentType: result.ContentType,
        contentLength: result.ContentLength,
        etag: result.ETag,
      };
    },

    async healthCheck(): Promise<boolean> {
      try {
        await client.send(new HeadBucketCommand({ Bucket: config.bucket }));
        return true;
      } catch {
        return false;
      }
    },

    async usedBytes(): Promise<number> {
      // Listing entire buckets is expensive; quotas use DB totals instead.
      return 0;
    },
  };
}
