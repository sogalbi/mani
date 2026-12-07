import { test } from "node:test";
import assert from "node:assert/strict";

import { REQUIRED_IN_PRODUCTION, deployEnvProblems } from "./deploy-guard.ts";

function jwt(payload: object): string {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part(payload)}.signature`;
}

const PRODUCTION = {
  VERCEL_ENV: "production",
  NEXT_PUBLIC_SUPABASE_URL: "https://abcdefghijklmnop.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxx",
  NEXT_PUBLIC_SITE_URL: "https://example.vercel.app",
  OPERATOR_NAME: "운영자",
  PRIVACY_OFFICER: "홍길동",
  CONTACT_EMAIL: "contact@example.com",
};

test("local and CI builds without settings pass", () => {
  assert.deepEqual(deployEnvProblems({}), []);
  assert.deepEqual(deployEnvProblems({ CI: "true", COLLECTOR_DATABASE_URL: "postgresql://u:p@localhost/db" }), []);
});

test("a complete production configuration passes, including a legacy anon JWT", () => {
  assert.deepEqual(deployEnvProblems(PRODUCTION), []);
  assert.deepEqual(
    deployEnvProblems({ ...PRODUCTION, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt({ role: "anon" }) }),
    [],
  );
});

test("a secret key in a browser-visible variable fails every build", () => {
  for (const env of [
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_abc" },
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt({ role: "service_role" }) },
    { NEXT_PUBLIC_ANYTHING: " sb_secret_abc" },
  ]) {
    const problems = deployEnvProblems(env);
    assert.equal(problems.length, 1, JSON.stringify(problems));
    assert.ok(!problems[0].includes("sb_secret_abc"), "values are never printed");
  }
});

test("hosted builds refuse keys that bypass RLS and database passwords under any name", () => {
  const problems = deployEnvProblems({
    ...PRODUCTION,
    SUPABASE_SERVICE_ROLE_KEY: jwt({ role: "service_role" }),
    SUPABASE_SECRET_KEY: "sb_secret_abc",
    POSTGRES_URL: "postgres://postgres.ref:hunter2@aws-0-ap-northeast-2.pooler.supabase.com:6543/postgres",
  });
  assert.equal(problems.length, 3, JSON.stringify(problems));
  assert.ok(problems.every((p) => !p.includes("hunter2") && !p.includes("sb_secret_abc")));
  assert.equal(deployEnvProblems({ VERCEL_ENV: "preview", SUPABASE_SECRET_KEY: "sb_secret_abc" }).length, 1);
});

test("production needs every setting, https URLs and a contact address", () => {
  const problems = deployEnvProblems({ VERCEL_ENV: "production" });
  assert.equal(problems.length, REQUIRED_IN_PRODUCTION.length);
  assert.deepEqual(
    deployEnvProblems({ ...PRODUCTION, NEXT_PUBLIC_SITE_URL: "http://example.com", CONTACT_EMAIL: "nobody" }),
    ["NEXT_PUBLIC_SITE_URL must be an https URL", "CONTACT_EMAIL is not an email address"],
  );
});
