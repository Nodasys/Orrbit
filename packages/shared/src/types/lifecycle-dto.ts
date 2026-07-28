export type LifecycleJobStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export interface LifecycleJobDTO {
  id: string;
  type: "account_deletion" | "workspace_deletion" | "data_export" | "retention";
  status: LifecycleJobStatus;
  targetType: string;
  targetId: string;
  phase: string;
  processedItems: number;
  totalItems: number | null;
  runAfter: string;
  attempts: number;
  lastError: string | null;
  report: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}
