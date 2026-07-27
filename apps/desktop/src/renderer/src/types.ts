import type { UserDTO } from "@orrbit/shared";

/** Session payload persisted through the preload bridge. */
export interface OrrbitSession {
  user: UserDTO;
  accessToken: string | null;
  sessionId: string;
}
