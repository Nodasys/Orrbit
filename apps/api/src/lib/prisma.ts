import { PrismaClient } from "@prisma/client";
import { isProd } from "../config/env.js";

/**
 * Single PrismaClient instance for the whole process. Reused across modules to
 * avoid exhausting the connection pool.
 */
export const prisma = new PrismaClient({
  log: isProd ? ["warn", "error"] : ["warn", "error"],
});

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
}
