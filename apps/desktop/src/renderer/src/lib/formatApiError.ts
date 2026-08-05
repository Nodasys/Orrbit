import { ApiError } from "./api.js";
import { getUserFacingErrorMessage } from "./user-facing-error.js";

export function formatApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const body = error.details as { fields?: Record<string, string> } | undefined;
    if (body?.fields && typeof body.fields === "object") {
      const messages = Object.entries(body.fields).map(([field, message]) =>
        field === "_root" ? message : `${field}: ${message}`,
      );
      if (messages.length > 0) return messages.join(" · ");
    }
    if (typeof error.details === "object" && error.details !== null) {
      const flattened = error.details as {
        fieldErrors?: Record<string, string[]>;
        formErrors?: string[];
      };
      const fieldMessages = Object.entries(flattened.fieldErrors ?? {}).flatMap(
        ([field, messages]) => messages.map((message) => `${field}: ${message}`),
      );
      if (fieldMessages.length > 0) return fieldMessages.join(" · ");
      if (flattened.formErrors?.length) return flattened.formErrors.join(" · ");
    }
    return getUserFacingErrorMessage(error, "generic");
  }
  return getUserFacingErrorMessage(error, "generic") || fallback;
}
