import type { AuthTokensDTO, UserDTO } from "@orrbit/shared";

/** Session payload persisted through the preload bridge. */
export interface OrrbitSession {
  user: UserDTO;
  tokens: AuthTokensDTO;
  sessionId: string;
}
