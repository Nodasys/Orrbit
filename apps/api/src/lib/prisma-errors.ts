import { Prisma } from "@prisma/client";

interface MappedUniqueError {
  code: string;
  message: string;
  field: string;
}

const USER_FIELD_MESSAGES: Record<string, MappedUniqueError> = {
  email: {
    code: "EMAIL_ALREADY_USED",
    field: "email",
    message: "This email address is already in use.",
  },
  username: {
    code: "USERNAME_ALREADY_USED",
    field: "username",
    message: "This username is already in use.",
  },
  usernameNormalized: {
    code: "USERNAME_ALREADY_USED",
    field: "username",
    message: "This username is already in use.",
  },
};

const ROLE_FIELD_MESSAGES: Record<string, MappedUniqueError> = {
  name: {
    code: "ROLE_NAME_ALREADY_USED",
    field: "name",
    message: "A role with this name already exists.",
  },
  builtInKey: {
    code: "ROLE_ALREADY_EXISTS",
    field: "builtInKey",
    message: "This built-in role already exists.",
  },
};

function targetFields(error: Prisma.PrismaClientKnownRequestError): string[] {
  const target = error.meta?.target;
  if (Array.isArray(target)) return target.map(String);
  if (typeof target === "string") return [target];
  return [];
}

export function mapPrismaUniqueViolation(
  error: Prisma.PrismaClientKnownRequestError,
): MappedUniqueError | null {
  if (error.code !== "P2002") return null;
  const fields = targetFields(error);

  for (const field of fields) {
    if (USER_FIELD_MESSAGES[field]) return USER_FIELD_MESSAGES[field];
    if (ROLE_FIELD_MESSAGES[field]) return ROLE_FIELD_MESSAGES[field];
  }

  if (fields.some((field) => field.includes("username"))) {
    return USER_FIELD_MESSAGES.usernameNormalized ?? USER_FIELD_MESSAGES.username ?? null;
  }

  return null;
}

export function isPrismaUniqueViolation(
  error: unknown,
): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
