import { session } from "electron";
import { buildRendererCsp } from "./csp-policy.js";

let installed = false;
let currentApiBaseUrl: string | null = null;

export function installRendererCsp(isDev: boolean): void {
  if (installed) return;
  installed = true;
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const csp = buildRendererCsp({ apiBaseUrl: currentApiBaseUrl, isDev });
    const headers = { ...details.responseHeaders };
    headers["Content-Security-Policy"] = [csp];
    callback({ responseHeaders: headers });
  });
}

export function applyInstanceCsp(apiBaseUrl: string | null): void {
  currentApiBaseUrl = apiBaseUrl;
}
