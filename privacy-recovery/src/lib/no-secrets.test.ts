// Guard: the web app must never use a service-role key (it would bypass RLS),
// and .env.example must hold names only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

test("no source file references a service-role or secret key", () => {
  const offenders = files(join(root, "src"))
    .filter((f) => !f.endsWith(".test.ts"))
    .filter((f) => /service_role|SERVICE_ROLE|SUPABASE_SECRET|sb_secret_/.test(readFileSync(f, "utf8")));
  assert.deepEqual(offenders, []);
});

test(".env.example lists names without values", () => {
  const lines = readFileSync(join(root, ".env.example"), "utf8")
    .split("\n")
    .filter((l) => l.trim() && !l.trim().startsWith("#"));
  assert.ok(lines.length > 0);
  for (const line of lines) {
    assert.match(line, /^[A-Z][A-Z0-9_]*=$/, line);
  }
});
