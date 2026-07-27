export function assertDestructiveTestDatabase(
  rawUrl = process.env.DATABASE_URL,
): void {
  if (!rawUrl) throw new Error("DATABASE_URL is required for integration tests");

  const url = new URL(rawUrl);
  const database = url.pathname.replace(/^\/+/, "");
  const schema = url.searchParams.get("schema") ?? "public";
  if (!/test/i.test(database) && !/test/i.test(schema)) {
    throw new Error(
      `Refusing destructive integration tests against database "${database}", schema "${schema}". Use a dedicated test database or schema.`,
    );
  }
}
