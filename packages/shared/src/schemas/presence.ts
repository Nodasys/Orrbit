import { z } from "zod";
import { USER_PRESENCE_STATUSES } from "../constants/presence.js";

export const updateUserPresenceSchema = z.object({
  status: z.enum(USER_PRESENCE_STATUSES),
});

export type UpdateUserPresenceInput = z.infer<typeof updateUserPresenceSchema>;
