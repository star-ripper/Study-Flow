import test from "node:test";
import assert from "node:assert/strict";
import { safeUrl } from "./safeUrl.js";

test("safeUrl allows safe https and single-slash relative URLs", () => {
  assert.equal(safeUrl("https://example.org/notes.pdf"), "https://example.org/notes.pdf");
  assert.equal(safeUrl("/api/materials/123/file"), "/api/materials/123/file");
});

test("safeUrl blocks javascript:, data:, vbscript:, http:, and protocol-relative URLs", () => {
  assert.equal(safeUrl("javascript:alert('XSS')"), null);
  assert.equal(safeUrl("  JAVASCRIPT:alert(1) "), null);
  assert.equal(safeUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(safeUrl("vbscript:msgbox(1)"), null);
  assert.equal(safeUrl("http://example.org/notes.pdf"), null);
  assert.equal(safeUrl("//evil.example/payload"), null);
  assert.equal(safeUrl(""), null);
  assert.equal(safeUrl(null), null);
});
