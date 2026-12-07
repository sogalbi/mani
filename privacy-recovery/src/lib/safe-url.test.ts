import { test } from "node:test";
import assert from "node:assert/strict";

import { safeExternalUrl, safeNextPath, uuidOrNull } from "./safe-url.ts";

test("only public https URLs become links", () => {
  assert.equal(safeExternalUrl("https://www.kopico.go.kr/"), "https://www.kopico.go.kr/");
  assert.equal(
    safeExternalUrl("https://www.gabia.com/gabia_notice/view.php?seq_no=45667"),
    "https://www.gabia.com/gabia_notice/view.php?seq_no=45667",
  );
  for (const bad of [
    "http://example.com/",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "https://user:pass@example.com/",
    "https://127.0.0.1/",
    "https://10.0.0.8/admin",
    "https://[::1]/",
    "https://localhost/",
    "https://intranet/",
    "https://router.local/",
    "https://svc.internal/",
    "not a url",
    "",
    42,
    null,
    "https://example.com/" + "a".repeat(2100),
  ]) {
    assert.equal(safeExternalUrl(bad), null, String(bad).slice(0, 60));
  }
});

test("sign-in redirects stay on this site", () => {
  assert.equal(safeNextPath("/admin"), "/admin");
  assert.equal(safeNextPath("/incidents/gabia-2026-09"), "/incidents/gabia-2026-09");
  for (const bad of ["https://evil.example/", "//evil.example/", "/\\evil.example", "admin", "/a\nb", null, undefined]) {
    assert.equal(safeNextPath(bad), "/", String(bad));
  }
});

test("uuids are validated before reaching the database", () => {
  assert.equal(uuidOrNull("6BB5763B-5B69-5F56-95E2-583B287535BF"), "6bb5763b-5b69-5f56-95e2-583b287535bf");
  assert.equal(uuidOrNull("6bb5763b-5b69-5f56-95e2-583b287535bf' or 1=1"), null);
  assert.equal(uuidOrNull(""), null);
});
