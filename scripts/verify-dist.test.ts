import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import type { ContentData } from "../src/types/content.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST_DIR = join(ROOT, "dist");

const MAX_JS_GZIP_BYTES = 30 * 1024; // README target: < 30 KB gzipped
const MAX_CSS_GZIP_BYTES = 15 * 1024; // README target: < 15 KB gzipped

describe("production dist/ verification", () => {
  it("emits dist/index.html with existing JS and CSS bundles", () => {
    const indexPath = join(DIST_DIR, "index.html");
    assert.ok(
      existsSync(indexPath),
      "dist/index.html not found — run `pnpm build` first",
    );

    const html = readFileSync(indexPath, "utf8");
    const scriptMatches = [
      ...html.matchAll(/<script[^>]+src="(\/assets\/[^"]+\.js)"/g),
    ];
    const cssMatches = [
      ...html.matchAll(/<link[^>]+href="(\/assets\/[^"]+\.css)"/g),
    ];

    assert.ok(
      scriptMatches.length > 0,
      "dist/index.html must reference at least one built JS asset",
    );
    assert.ok(
      cssMatches.length > 0,
      "dist/index.html must reference at least one built CSS asset",
    );

    let totalJsGzip = 0;
    for (const [, relPath] of scriptMatches) {
      const fullPath = join(DIST_DIR, relPath.slice(1));
      assert.ok(existsSync(fullPath), `missing built JS asset: ${relPath}`);
      const js = readFileSync(fullPath, "utf8");
      assert.ok(js.length > 0, `built JS asset is empty: ${relPath}`);
      assert.ok(
        !js.includes("__CONTENT_VERSION"),
        `unreplaced __CONTENT_VERSION define in ${relPath}`,
      );
      totalJsGzip += gzipSync(js).byteLength;
    }

    let totalCssGzip = 0;
    let combinedCss = "";
    for (const [, relPath] of cssMatches) {
      const fullPath = join(DIST_DIR, relPath.slice(1));
      assert.ok(existsSync(fullPath), `missing built CSS asset: ${relPath}`);
      const css = readFileSync(fullPath, "utf8");
      assert.ok(css.length > 0, `built CSS asset is empty: ${relPath}`);
      combinedCss += css;
      totalCssGzip += gzipSync(css).byteLength;
    }

    assert.ok(
      combinedCss.includes("--color-background"),
      "built CSS missing theme custom property --color-background",
    );
    assert.ok(
      combinedCss.includes('[data-theme="dark"]') ||
        combinedCss.includes("[data-theme=dark]"),
      "built CSS missing dark theme selector",
    );
    assert.ok(
      combinedCss.includes("prefers-reduced-motion"),
      "built CSS missing prefers-reduced-motion media query",
    );

    assert.ok(
      totalJsGzip < MAX_JS_GZIP_BYTES,
      `initial JS bundle ${(totalJsGzip / 1024).toFixed(2)} KB gzipped exceeds 30 KB budget`,
    );
    assert.ok(
      totalCssGzip < MAX_CSS_GZIP_BYTES,
      `CSS bundle ${(totalCssGzip / 1024).toFixed(2)} KB gzipped exceeds 15 KB budget`,
    );
  });

  it("copies content.json and all referenced app icons into dist/", () => {
    const contentPath = join(DIST_DIR, "content.json");
    assert.ok(existsSync(contentPath), "dist/content.json is missing");

    const data = JSON.parse(readFileSync(contentPath, "utf8")) as ContentData;
    assert.ok(data.apps.length > 0, "dist/content.json has no apps");

    for (const app of data.apps) {
      const iconPath = join(DIST_DIR, app.icon.replace(/^\//, ""));
      assert.ok(
        existsSync(iconPath),
        `dist is missing icon ${app.icon} referenced by ${app.id}`,
      );
    }
  });
});
