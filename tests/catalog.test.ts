import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildShelves,
  countShelfApps,
  getCategories,
  matchesAppQuery,
} from "../src/lib/catalog.ts";
import type { App } from "../src/types/content.ts";

const SAMPLE_APPS: App[] = [
  {
    id: "taskman",
    name: "Taskman",
    tagline: "Task manager built as a React/Rust-WASM hybrid",
    category: "tools",
    status: "live",
    icon: "/icons/taskman.svg",
    accent: "#ffd43b",
    tags: ["React", "Rust", "WASM", "PWA"],
    launchUrl: "https://heyy.foo/taskman",
  },
  {
    id: "vector-chess",
    name: "Vector Chess",
    tagline: "Vaporwave chess on the hexagon",
    category: "games",
    status: "live",
    icon: "/icons/vector-chess.svg",
    accent: "#a78bfa",
    tags: ["Godot", "WebGL", "WASM"],
    launchUrl: "https://heyy.foo/vector-chess",
  },
  {
    id: "lymph",
    name: "Lymph",
    tagline: "Offline bio-data analytics",
    category: "tools",
    status: "live",
    icon: "/icons/lymph.svg",
    accent: "#f472b6",
    tags: ["React", "PWA"],
    launchUrl: "https://heyy.foo/lymph",
  },
  {
    id: "pocketpage",
    name: "PocketPage",
    tagline: "A pocket browser for a 1990s that never happened",
    category: "experiments",
    status: "wip",
    icon: "/icons/pocketpage.svg",
    accent: "#34d399",
    tags: ["WebGPU"],
    repoUrl: "https://github.com/mdsolarflare/PocketPage",
  },
];

describe("catalog helpers", () => {
  it("preserves first-seen category order without duplicates", () => {
    assert.deepEqual(getCategories(SAMPLE_APPS), [
      "tools",
      "games",
      "experiments",
    ]);
  });

  it("matches apps case-insensitively by name, tagline, category, or tags", () => {
    const [taskman, vectorChess] = SAMPLE_APPS;
    assert.equal(matchesAppQuery(taskman, ""), true);
    assert.equal(matchesAppQuery(taskman, "   "), true);
    assert.equal(matchesAppQuery(taskman, "TASK"), true);
    assert.equal(matchesAppQuery(taskman, "hybrid"), true);
    assert.equal(matchesAppQuery(taskman, "tools"), true);
    assert.equal(matchesAppQuery(taskman, "pwa"), true);
    assert.equal(matchesAppQuery(vectorChess, "godot"), true);
    assert.equal(matchesAppQuery(vectorChess, "nonexistent"), false);
  });

  it("groups filtered apps into non-empty shelves and counts visible apps", () => {
    const allShelves = buildShelves(SAMPLE_APPS, "");
    assert.deepEqual(
      allShelves.map((s) => [s.category, s.apps.map((a) => a.id)]),
      [
        ["tools", ["taskman", "lymph"]],
        ["games", ["vector-chess"]],
        ["experiments", ["pocketpage"]],
      ],
    );
    assert.equal(countShelfApps(allShelves), 4);

    const wasmShelves = buildShelves(SAMPLE_APPS, "wasm");
    assert.deepEqual(
      wasmShelves.map((s) => [s.category, s.apps.map((a) => a.id)]),
      [
        ["tools", ["taskman"]],
        ["games", ["vector-chess"]],
      ],
    );
    assert.equal(countShelfApps(wasmShelves), 2);

    const emptyShelves = buildShelves(SAMPLE_APPS, "no-match-anywhere");
    assert.deepEqual(emptyShelves, []);
    assert.equal(countShelfApps(emptyShelves), 0);
  });
});
