import type { DmMessageDTO } from "@orrbit/shared";

export function isSameMessageDate(left: string, right: string): boolean {
  const a = new Date(left);
  const b = new Date(right);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function shouldGroupDmMessage(
  previous: DmMessageDTO | undefined,
  message: DmMessageDTO,
): boolean {
  if (!previous || previous.type === "system" || message.type === "system") return false;
  if (previous.senderId !== message.senderId) return false;
  if (!isSameMessageDate(previous.createdAt, message.createdAt)) return false;
  if (Date.parse(message.createdAt) - Date.parse(previous.createdAt) >= 5 * 60_000) return false;
  if (
    previous.replyTo ||
    message.replyTo ||
    previous.parentId ||
    message.parentId ||
    previous.quotations.length > 0 ||
    message.quotations.length > 0
  ) {
    return false;
  }
  return previous.type === message.type;
}
