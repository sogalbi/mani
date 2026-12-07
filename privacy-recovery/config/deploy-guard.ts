// Build-time checks run from next.config.ts. Kept outside src/ on purpose: it
// has to name the secret-key formats it refuses, and src/ must never mention
// them (src/lib/no-secrets.test.ts). Problems name variables, never values.

export type DeployEnv = Record<string, string | undefined>;

export const REQUIRED_IN_PRODUCTION = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SITE_URL",
  "OPERATOR_NAME",
  "PRIVACY_OFFICER",
  "CONTACT_EMAIL",
] as const;

function jwtRole(value: string): string | null {
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (payload && typeof payload === "object" && "role" in payload && typeof payload.role === "string") {
      return payload.role;
    }
  } catch {
    // not a JWT
  }
  return null;
}

function isSecretKey(value: string): boolean {
  const v = value.trim();
  return v.startsWith("sb_secret_") || jwtRole(v) === "service_role";
}

function isDatabaseUrlWithPassword(value: string): boolean {
  return /^postgres(?:ql)?:\/\/[^/\s:@]+:[^@\s]+@/i.test(value.trim());
}

function isHttps(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

export function deployEnvProblems(env: DeployEnv): string[] {
  const problems: string[] = [];

  // Every build: nothing sent to the browser may be a secret key.
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith("NEXT_PUBLIC_") && value && isSecretKey(value)) {
      problems.push(`${name} holds a Supabase secret/service_role key; only the publishable key may be public`);
    }
  }

  // Hosted builds (Vercel preview and production): the web app runs as anon or
  // as the signed-in user only, so it must not even hold keys that bypass RLS
  // or database passwords (the Vercel Supabase integration adds both).
  if (env.VERCEL_ENV) {
    for (const [name, value] of Object.entries(env)) {
      if (!value || name.startsWith("NEXT_PUBLIC_")) continue;
      if (isSecretKey(value)) problems.push(`${name} holds a key that bypasses RLS; remove it from the web app`);
      else if (isDatabaseUrlWithPassword(value)) problems.push(`${name} holds a database password; remove it from the web app`);
    }
  }

  if (env.VERCEL_ENV !== "production") return problems;

  for (const name of REQUIRED_IN_PRODUCTION) {
    if (!env[name]?.trim()) problems.push(`${name} is not set`);
  }
  for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SITE_URL"] as const) {
    if (env[name]?.trim() && !isHttps(env[name])) problems.push(`${name} must be an https URL`);
  }
  const email = env.CONTACT_EMAIL?.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push("CONTACT_EMAIL is not an email address");
  return problems;
}
