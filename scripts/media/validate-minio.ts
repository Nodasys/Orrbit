import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createS3StorageAdapter } from "../../apps/api/src/modules/media/storage/s3.js";
import { withMediaTestDatabase } from "./test-database.js";

const endpoint = "http://127.0.0.1:9000";
const accessKeyId = "orrbit_minio_test";
const secretAccessKey = "orrbit_minio_test_password";
const bucket = `orrbit-media-${randomUUID()}`;
const compose = ["compose", "--profile", "media-integration"];

function docker(...args: string[]): void {
  execFileSync("docker", [...compose, ...args], { stdio: "inherit" });
}

function runUploadWorkflow(databaseUrl: string): void {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--import",
      "./apps/api/src/tests/test-lifecycle.ts",
      "--test",
      "apps/api/src/modules/media/upload.integration.test.ts",
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        TEST_DATABASE_URL: databaseUrl,
        MEDIA_TEST_STORAGE_DRIVER: "s3",
        MEDIA_TEST_EXPECTED_ENCRYPTION_STATE: "external_unverified",
        ATTACHMENTS_STORAGE_DRIVER: "s3",
        S3_ENDPOINT: endpoint,
        S3_REGION: "us-east-1",
        S3_BUCKET: bucket,
        S3_ACCESS_KEY_ID: accessKeyId,
        S3_SECRET_ACCESS_KEY: secretAccessKey,
        S3_FORCE_PATH_STYLE: "true",
        S3_SERVER_SIDE_ENCRYPTION: "none",
      },
      stdio: "inherit",
    },
  );
  if (result.status !== 0) throw new Error(`MinIO upload workflow exited ${result.status}`);
}

async function validateMinio(databaseUrl: string): Promise<void> {
  const client = new S3Client({
    endpoint,
    region: "us-east-1",
    forcePathStyle: true,
    maxAttempts: 1,
    credentials: { accessKeyId, secretAccessKey },
  });
  const plainStorage = createS3StorageAdapter({
    endpoint,
    region: "us-east-1",
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle: true,
  });
  const durableKey = "integration/restart.bin";

  docker("up", "-d", "--wait", "minio-test");
  try {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    await plainStorage.putObject({
      key: durableKey,
      body: Buffer.from("0123456789"),
      contentType: "application/octet-stream",
    });
    assert.equal(plainStorage.encryptionState, "external_unverified");
    assert.equal(await plainStorage.healthCheck(), true);
    assert.equal(await plainStorage.exists(durableKey), true);
    assert.deepEqual(await plainStorage.getObjectBuffer(durableKey), Buffer.from("0123456789"));
    const ranged = await plainStorage.getObjectRange(durableKey, 2, 5);
    const chunks: Buffer[] = [];
    for await (const chunk of ranged.body) chunks.push(Buffer.from(chunk));
    assert.deepEqual(Buffer.concat(chunks), Buffer.from("2345"));

    const unsigned = await fetch(`${endpoint}/${bucket}/${durableKey}`);
    assert.equal(unsigned.status, 403);
    const signedUrl = await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: bucket, Key: durableKey }),
      { expiresIn: 1 },
    );
    assert.equal((await fetch(signedUrl)).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 2_100));
    assert.equal((await fetch(signedUrl)).status, 403);

    const encryptedStorage = createS3StorageAdapter({
      endpoint,
      region: "us-east-1",
      bucket,
      accessKeyId,
      secretAccessKey,
      forcePathStyle: true,
      serverSideEncryption: "AES256",
    });
    await assert.rejects(() =>
      encryptedStorage.putObject({
        key: "integration/requires-kms.bin",
        body: Buffer.from("must fail closed"),
        contentType: "application/octet-stream",
      }),
    );

    const wrongCredentials = createS3StorageAdapter({
      endpoint,
      region: "us-east-1",
      bucket,
      accessKeyId: "wrong",
      secretAccessKey: "wrong",
      forcePathStyle: true,
    });
    assert.equal(await wrongCredentials.healthCheck(), false);
    assert.equal(await plainStorage.exists("integration/missing.bin"), false);
    await assert.rejects(() => plainStorage.getObjectBuffer("integration/missing.bin"));
    await assert.rejects(() =>
      plainStorage.putObject({
        key: "../escape.bin",
        body: Buffer.from("x"),
        contentType: "application/octet-stream",
      }),
    );

    docker("stop", "minio-test");
    assert.equal(await plainStorage.healthCheck(), false);
    docker("up", "-d", "--wait", "minio-test");
    assert.deepEqual(await plainStorage.getObjectBuffer(durableKey), Buffer.from("0123456789"));
    runUploadWorkflow(databaseUrl);
  } finally {
    try {
      docker("up", "-d", "--wait", "minio-test");
      let continuationToken: string | undefined;
      do {
        const listed = await client.send(
          new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: continuationToken }),
        );
        if (listed.Contents?.length) {
          await client.send(
            new DeleteObjectsCommand({
              Bucket: bucket,
              Delete: {
                Objects: listed.Contents.flatMap(({ Key }) => (Key ? [{ Key }] : [])),
                Quiet: true,
              },
            }),
          );
        }
        continuationToken = listed.NextContinuationToken;
      } while (continuationToken);
      await client.send(new DeleteBucketCommand({ Bucket: bucket }));
    } catch {
      // The primary failure remains the useful diagnostic.
    }
    docker("stop", "minio-test");
  }
}

async function main(): Promise<void> {
  await withMediaTestDatabase(validateMinio);
  console.log(
    "MinIO validation passed: private signed/range delivery, auth failures, SSE fail-closed, restart durability, and resumable upload workflow.",
  );
}

void main();
