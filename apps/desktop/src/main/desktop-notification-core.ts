export function rememberStableNotification(
  ids: Set<string>,
  id: string,
  limit = 500,
): boolean {
  if (ids.has(id)) return false;
  ids.add(id);
  if (ids.size > limit) ids.delete(ids.values().next().value!);
  return true;
}

