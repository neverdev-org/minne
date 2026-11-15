import assert from "node:assert/strict";
import { test } from "node:test";
import { ICON_MAX_AGE_SECONDS, staticHeadersFor } from "./static-headers";

const dist = "/app/frontend/dist";

test("manifest is served as application/manifest+json", () => {
  assert.equal(
    staticHeadersFor(`${dist}/manifest.webmanifest`)["Content-Type"],
    "application/manifest+json; charset=utf-8",
  );
});

test("icons are cached long", () => {
  for (const name of [
    "favicon.ico",
    "favicon.svg",
    "apple-touch-icon.png",
    "icon-192.png",
    "icon-512.png",
    "icon-maskable-512.png",
    "icon.svg",
    "icon-maskable.svg",
    "mark.svg",
  ]) {
    assert.equal(staticHeadersFor(`${dist}/${name}`)["Cache-Control"], `public, max-age=${ICON_MAX_AGE_SECONDS}`, name);
  }
});

test("other files keep the defaults", () => {
  for (const name of ["index.html", "assets/index-abc123.js", "iconography.png"]) {
    assert.deepEqual(staticHeadersFor(`${dist}/${name}`), {}, name);
  }
});
