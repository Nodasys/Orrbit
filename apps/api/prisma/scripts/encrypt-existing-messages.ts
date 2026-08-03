import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { config as loadEnv } from "dotenv";
import { toEncryptedMessageFields } from "../../src/lib/message-crypto.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, "../../../../.env") });

const prisma = new PrismaClient();

async function encryptTable(
  label: string,
  rows: Array<{ id: string; content: string }>,
  update: (id: string, fields: ReturnType<typeof toEncryptedMessageFields>) => Promise<void>,
) {
  if (rows.length === 0) {
    console.log(`No ${label} rows to encrypt.`);
    return;
  }
  for (const row of rows) {
    await update(row.id, toEncryptedMessageFields(row.content));
  }
  console.log(`Encrypted ${rows.length} ${label} row(s).`);
}

async function main() {
  const channelMessages = await prisma.$queryRaw<Array<{ id: string; content: string }>>`
    SELECT "id", "content" FROM "Message" WHERE "content" IS NOT NULL
  `;
  await encryptTable("channel message", channelMessages, async (id, fields) => {
    await prisma.message.update({ where: { id }, data: fields });
  });

  const conversationMessages = await prisma.$queryRaw<Array<{ id: string; content: string }>>`
    SELECT "id", "content" FROM "ConversationMessage" WHERE "content" IS NOT NULL
  `;
  await encryptTable("conversation message", conversationMessages, async (id, fields) => {
    await prisma.conversationMessage.update({ where: { id }, data: fields });
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
