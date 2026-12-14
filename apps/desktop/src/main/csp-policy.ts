/**
 * Multi-instance CSP: connect-src is derived from the validated active instance.
 * LiveKit and media may use hosts returned by that instance; https/wss keep voice working
 * without opening arbitrary schemes. Scripts stay packaged-only.
 */
export function buildRendererCsp(options: { apiBaseUrl: string | null; isDev: boolean }): string {
  const connect = new Set<string>(["'self'", "blob:"]);
  if (options.isDev) {
    connect.add("http://127.0.0.1:*");
    connect.add("http://localhost:*");
    connect.add("ws://127.0.0.1:*");
    connect.add("ws://localhost:*");
  }
  if (options.apiBaseUrl) {
    try {
      const url = new URL(options.apiBaseUrl);
      if (url.protocol === "https:" || url.protocol === "http:") {
        connect.add(url.origin);
        connect.add(url.protocol === "https:" ? `wss://${url.host}` : `ws://${url.host}`);
      }
    } catch {
      /* ignore invalid instance */
    }
  }
  // LiveKit / TURN hosts are instance-provided and vary; constrain to TLS websocket/HTTP only.
  connect.add("https:");
  connect.add("wss:");

  const scriptSrc = options.isDev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'";
  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http:",
    "media-src 'self' blob: data: https: http:",
    "font-src 'self' data:",
    `connect-src ${[...connect].join(" ")}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "worker-src 'self' blob:",
  ].join("; ");
}
