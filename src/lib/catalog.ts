import type { App } from "../types/content.ts";

export interface AppShelf {
  category: string;
  apps: App[];
}

/**
 * Returns unique categories in first-seen order so `content.json` controls
 * the shelf display order.
 */
export function getCategories(apps: readonly App[]): string[] {
  const seen: string[] = [];
  for (const app of apps) {
    if (!seen.includes(app.category)) {
      seen.push(app.category);
    }
  }
  return seen;
}

/** Case-insensitive match across app name, tagline, category, and tags. */
export function matchesAppQuery(app: App, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  return [app.name, app.tagline, app.category, ...(app.tags ?? [])].some(
    (field) => field.toLowerCase().includes(q),
  );
}

/** Groups matching apps into non-empty category shelves. */
export function buildShelves(
  apps: readonly App[],
  rawQuery: string,
): AppShelf[] {
  return getCategories(apps)
    .map((category) => ({
      category,
      apps: apps.filter(
        (app) => app.category === category && matchesAppQuery(app, rawQuery),
      ),
    }))
    .filter((shelf) => shelf.apps.length > 0);
}

export function countShelfApps(shelves: readonly AppShelf[]): number {
  return shelves.reduce((total, shelf) => total + shelf.apps.length, 0);
}
