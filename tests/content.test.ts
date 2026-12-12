import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { ContentData } from "../src/types/content.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = join(ROOT, "public");
const CONTENT_PATH = join(PUBLIC_DIR, "content.json");

const VALID_STATUSES = new Set(["live", "wip", "retired"]);
const VALID_SIZES = new Set(["featured", "standard", "small"]);
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function assertHttpsUrl(value: string, label: string): void {
  const parsed = new URL(value);
  assert.equal(
    parsed.protocol,
    "https:",
    `${label} must use https:// (got ${value})`,
  );
}

describe("public/content.json integrity", () => {
  const raw = readFileSync(CONTENT_PATH, "utf8");
  const data = JSON.parse(raw) as ContentData;

  it("defines a non-empty list of apps with unique IDs", () => {
    assert.ok(Array.isArray(data.apps), "apps must be an array");
    assert.ok(data.apps.length > 0, "apps must not be empty");

    const seenIds = new Set<string>();
    for (const app of data.apps) {
      assert.equal(typeof app.id, "string");
      assert.ok(app.id.trim().length > 0, "app.id must be non-empty");
      assert.ok(!seenIds.has(app.id), `duplicate app.id: ${app.id}`);
      seenIds.add(app.id);
    }
  });

  it("validates required fields, statuses, sizes, accent colors, and URLs", () => {
    for (const app of data.apps) {
      assert.ok(app.name.trim().length > 0, `${app.id}: name is required`);
      assert.ok(
        app.tagline.trim().length > 0,
        `${app.id}: tagline is required`,
      );
      assert.ok(
        app.category.trim().length > 0,
        `${app.id}: category is required`,
      );
      assert.ok(
        VALID_STATUSES.has(app.status),
        `${app.id}: invalid status "${app.status}"`,
      );
      if (app.size !== undefined) {
        assert.ok(
          VALID_SIZES.has(app.size),
          `${app.id}: invalid size "${app.size}"`,
        );
      }
      assert.match(
        app.accent,
        HEX_COLOR,
        `${app.id}: accent must be #rrggbb (got "${app.accent}")`,
      );
      if (app.date !== undefined) {
        assert.match(
          app.date,
          ISO_DATE,
          `${app.id}: date must be YYYY-MM-DD (got "${app.date}")`,
        );
      }
      if (app.tags !== undefined) {
        assert.ok(Array.isArray(app.tags), `${app.id}: tags must be an array`);
        for (const tag of app.tags) {
          assert.ok(
            typeof tag === "string" && tag.trim().length > 0,
            `${app.id}: each tag must be a non-empty string`,
          );
        }
      }
      if (app.status === "live") {
        assert.ok(app.launchUrl, `${app.id}: live apps must specify launchUrl`);
      }
      if (app.launchUrl) {
        assertHttpsUrl(app.launchUrl, `${app.id}.launchUrl`);
      }
      if (app.repoUrl) {
        assertHttpsUrl(app.repoUrl, `${app.id}.repoUrl`);
      }
    }
  });

  it("references icon files that exist and are non-empty in public/", () => {
    for (const app of data.apps) {
      assert.ok(
        app.icon.startsWith("/"),
        `${app.id}: icon path must start with "/" (got "${app.icon}")`,
      );
      const assetPath = join(PUBLIC_DIR, app.icon.slice(1));
      assert.ok(
        existsSync(assetPath),
        `${app.id}: icon file missing at public${app.icon}`,
      );
      assert.ok(
        statSync(assetPath).size > 0,
        `${app.id}: icon file is empty at public${app.icon}`,
      );
    }
  });

  it("keeps index.html favicon asset present in public/", () => {
    const html = readFileSync(join(ROOT, "index.html"), "utf8");
    const match = html.match(/<link[^>]*rel="icon"[^>]*href="([^"]+)"/);
    assert.ok(match, "index.html must declare a favicon <link rel='icon'>");
    const faviconPath = join(PUBLIC_DIR, match[1].replace(/^\//, ""));
    assert.ok(
      existsSync(faviconPath),
      `favicon missing at public/${match[1].replace(/^\//, "")}`,
    );
  });
});
