import { disconnectPrisma } from "./prisma.js";
import { disconnectRedis } from "./redis.js";

/** Close shared data clients in application shutdown order. */
export async function closeApiDataClients(): Promise<void> {
  await disconnectRedis();
  await disconnectPrisma();
}
