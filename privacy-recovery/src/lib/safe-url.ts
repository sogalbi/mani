// Links shown to visitors come from collected (untrusted) data. Only plain
// public HTTPS URLs become links; anything else is shown as text, if at all.

const LOCAL_HOST = /(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/i;

export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname;
  if (!host.includes(".") || LOCAL_HOST.test(host)) return null;
  // IP literals (v4 and bracketed v6) are never official sources.
  if (/^[\d.]+$/.test(host) || host.startsWith("[")) return null;
  return url.toString();
}

// Where to send someone after sign-in: a same-site path only.
export function safeNextPath(raw: unknown, fallback = "/"): string {
  if (typeof raw !== "string") return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(raw) || raw.length > 200) return fallback;
  return raw;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function uuidOrNull(raw: unknown): string | null {
  return typeof raw === "string" && UUID.test(raw) ? raw.toLowerCase() : null;
}
