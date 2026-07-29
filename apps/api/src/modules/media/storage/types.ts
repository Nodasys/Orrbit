export interface PutObjectInput {
  key: string;
  body: Buffer | NodeJS.ReadableStream;
  contentType: string;
  contentLength?: number;
}

export interface GetObjectResult {
  body: NodeJS.ReadableStream;
  contentType?: string;
  contentLength?: number;
  etag?: string;
}

export interface StorageAdapter {
  readonly driver: "local" | "s3";
  readonly encryptionState: "external_unverified" | "sse-s3";
  putObject(input: PutObjectInput): Promise<void>;
  getObject(key: string): Promise<GetObjectResult>;
  getObjectBuffer(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /** Optional byte range for streaming media. */
  getObjectRange(key: string, start: number, end: number): Promise<GetObjectResult>;
  healthCheck(): Promise<boolean>;
  /** Approximate used bytes for local driver; S3 may return 0 if listing is disabled. */
  usedBytes(): Promise<number>;
}
