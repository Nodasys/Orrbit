import { z } from "zod";

/** Problems go to the instance's administrators only; ideas are public and can be voted on. */
export const FEEDBACK_KINDS = ["problem", "idea"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_STATUSES = ["new", "planned", "in_progress", "done", "declined"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/** Still being considered or worked on. */
export const OPEN_FEEDBACK_STATUSES: readonly FeedbackStatus[] = ["new", "planned", "in_progress"];

export const FEEDBACK_LIMITS = {
  TITLE_MIN: 3,
  TITLE_MAX: 120,
  DETAILS_MAX: 5000,
  ADMIN_NOTE_MAX: 2000,
  DIAGNOSTIC_KEYS_MAX: 30,
  DIAGNOSTIC_VALUE_MAX: 300,
} as const;

/** Technical details a person chose to attach: flat, small, and never free-form blobs. */
export const feedbackDiagnosticsSchema = z
  .record(
    z.string().min(1).max(60),
    z.union([
      z.string().max(FEEDBACK_LIMITS.DIAGNOSTIC_VALUE_MAX),
      z.number().finite(),
      z.boolean(),
      z.null(),
    ]),
  )
  .refine((value) => Object.keys(value).length <= FEEDBACK_LIMITS.DIAGNOSTIC_KEYS_MAX, {
    message: "Too many diagnostic fields",
  });

export const createFeedbackSchema = z
  .object({
    kind: z.enum(FEEDBACK_KINDS),
    title: z.string().trim().min(FEEDBACK_LIMITS.TITLE_MIN).max(FEEDBACK_LIMITS.TITLE_MAX),
    details: z.string().trim().max(FEEDBACK_LIMITS.DETAILS_MAX).default(""),
    diagnostics: feedbackDiagnosticsSchema.optional(),
  })
  .strict()
  .refine((value) => value.kind !== "problem" || value.details.length > 0, {
    path: ["details"],
    message: "Describe the problem",
  });
export type CreateFeedbackInput = z.infer<typeof createFeedbackSchema>;

export const listIdeasQuerySchema = z.object({
  filter: z.enum(["open", "done", "declined", "all"]).default("open"),
  sort: z.enum(["top", "new"]).default("top"),
});
export type ListIdeasQuery = z.infer<typeof listIdeasQuerySchema>;

export const feedbackInboxQuerySchema = z.object({
  kind: z.enum(FEEDBACK_KINDS).optional(),
  status: z.enum(FEEDBACK_STATUSES).optional(),
});
export type FeedbackInboxQuery = z.infer<typeof feedbackInboxQuerySchema>;

export const updateFeedbackSchema = z
  .object({
    status: z.enum(FEEDBACK_STATUSES).optional(),
    adminNote: z.string().trim().max(FEEDBACK_LIMITS.ADMIN_NOTE_MAX).nullable().optional(),
  })
  .strict()
  .refine((value) => value.status !== undefined || value.adminNote !== undefined, {
    message: "Nothing to update",
  });
export type UpdateFeedbackInput = z.infer<typeof updateFeedbackSchema>;

export const feedbackIdParamSchema = z.object({ feedbackId: z.string().uuid() });

export interface FeedbackAuthorDTO {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface FeedbackDTO {
  id: string;
  kind: FeedbackKind;
  status: FeedbackStatus;
  title: string;
  details: string;
  /** Null when the account was deleted. */
  author: FeedbackAuthorDTO | null;
  mine: boolean;
  voteCount: number;
  hasVoted: boolean;
  adminNote: string | null;
  /** Only for the author and the instance's administrators. */
  diagnostics: Record<string, string | number | boolean | null> | null;
  createdAt: string;
  updatedAt: string;
}
