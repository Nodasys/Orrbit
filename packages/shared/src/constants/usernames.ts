/** Reserved usernames that cannot be registered. */
export const RESERVED_USERNAMES = new Set([
  "admin",
  "root",
  "system",
  "support",
  "security",
  "orrbit",
  "nodasys",
  "moderator",
  "owner",
  "null",
  "undefined",
  "deleted",
]);

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;
export const USERNAME_CHANGE_COOLDOWN_DAYS = 30;

/** Lowercase letters, digits, single underscores; 3–20 chars; starts with letter; ends with letter or digit. */
export const USERNAME_PATTERN = /^[a-z](?:[a-z0-9]|_(?!_)){1,18}[a-z0-9]$/;

/** Username change cooldown in milliseconds. */
export const USERNAME_CHANGE_COOLDOWN_MS =
  USERNAME_CHANGE_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
