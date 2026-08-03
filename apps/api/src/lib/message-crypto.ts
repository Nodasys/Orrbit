import { decryptString, type EncryptedPayload, encryptString } from "./encryption.js";

export function encryptMessageContent(content: string) {
  return encryptString(content);
}

export function decryptMessageContent(row: {
  encryptedContent: string;
  contentIv: string;
  contentAuthTag: string;
  encryptionKeyVersion: number;
}): string {
  return decryptString({
    ciphertext: row.encryptedContent,
    iv: row.contentIv,
    authTag: row.contentAuthTag,
    keyVersion: row.encryptionKeyVersion,
  });
}

export function toEncryptedMessageFields(content: string) {
  const encrypted = encryptMessageContent(content);
  return {
    encryptedContent: encrypted.ciphertext,
    contentIv: encrypted.iv,
    contentAuthTag: encrypted.authTag,
    encryptionKeyVersion: encrypted.keyVersion,
  };
}

export type EncryptedMessageRow = EncryptedPayload & {
  encryptedContent: string;
  contentIv: string;
  contentAuthTag: string;
  encryptionKeyVersion: number;
};
