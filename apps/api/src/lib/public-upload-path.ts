export function isPublicUploadPath(pathName: string): boolean {
  const relative = pathName.replaceAll("\\", "/").replace(/^\/+/, "");
  return (
    relative.startsWith("avatars/") ||
    relative.startsWith("workspace-icons/") ||
    relative.startsWith("dm-group-icons/")
  );
}
