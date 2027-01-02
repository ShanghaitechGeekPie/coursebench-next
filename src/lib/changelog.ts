import { readdir, readFile } from "fs/promises";
import { join } from "path";

export interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  content: string;
}

const CHANGELOG_DIR = join(process.cwd(), "src/assets/changelog");

function parseFrontmatter(raw: string, fallbackVersion: string): ChangelogEntry {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return {
      version: fallbackVersion,
      date: "",
      title: `v${fallbackVersion}`,
      content: raw.trim(),
    };
  }

  const [, header, body] = match;
  const meta: Record<string, string> = {};
  for (const line of header.split(/\r?\n/)) {
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const key = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim();
    if (key) meta[key] = value;
  }

  return {
    version: (meta.version || fallbackVersion).replace(/^v/i, ""),
    date: meta.date || "",
    title: meta.title || `v${meta.version || fallbackVersion}`,
    content: body.trim(),
  };
}

function compareSemverDesc(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return b.localeCompare(a);
}

/**
 * Loads all release notes from `src/assets/changelog/*.md`, sorted newest-first.
 */
export async function getChangelogs(): Promise<ChangelogEntry[]> {
  try {
    const files = await readdir(CHANGELOG_DIR);
    const mdFiles = files.filter((f) => f.endsWith(".md"));

    const entries = await Promise.all(
      mdFiles.map(async (filename) => {
        const raw = await readFile(join(CHANGELOG_DIR, filename), "utf-8");
        const fallbackVersion = filename.replace(/\.md$/i, "").replace(/^v/i, "");
        return parseFrontmatter(raw, fallbackVersion);
      }),
    );

    return entries.sort((a, b) => compareSemverDesc(a.version, b.version));
  } catch (err) {
    console.error("Failed to read changelog entries:", err);
    return [];
  }
}
