import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { marked } from "marked";

/**
 * Guides are Markdown files in content/guides, one per guide, named by their address.
 * A guide is a draft until its front matter says `draft: false`, so a forgotten line cannot publish it.
 */
export interface Guide {
  slug: string;
  title: string;
  description: string;
  author: string;
  date: string; // YYYY-MM-DD
  updated: string; // YYYY-MM-DD
  sources: string[]; // may hold Markdown links
  draft: boolean;
  body: string;
}

const DIR = join(process.cwd(), "content", "guides");

const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, "$2");

/** Front matter is `key: value` lines, and `- item` lines under a key that has no value. Nothing more of YAML. */
export function parseGuide(slug: string, raw: string): Guide {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`Guide ${slug}: no front matter.`);
  const fields: Record<string, string> = {};
  const lists: Record<string, string[]> = {};
  let key = "";
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim()) continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && key) {
      (lists[key] ??= []).push(unquote(item[1]));
      continue;
    }
    const pair = /^([A-Za-z]+):(.*)$/.exec(line);
    if (!pair) throw new Error(`Guide ${slug}: cannot read the line "${line}".`);
    key = pair[1];
    fields[key] = unquote(pair[2]);
  }
  const need = (name: string) => {
    if (!fields[name]) throw new Error(`Guide ${slug}: "${name}" is missing.`);
    return fields[name];
  };
  const date = (name: string) => {
    const v = need(name);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`Guide ${slug}: "${name}" must be YYYY-MM-DD.`);
    return v;
  };
  if (!lists.sources?.length) throw new Error(`Guide ${slug}: "sources" is missing.`);
  return {
    slug,
    title: need("title"),
    description: need("description"),
    author: need("author"),
    date: date("date"),
    updated: date("updated"),
    sources: lists.sources,
    draft: fields.draft !== "false",
    body: m[2].trim(),
  };
}

/** Every guide, drafts included, newest first. */
export function allGuides(dir = DIR): Guide[] {
  // Read from the project folder at run time. Without the notes, the build takes "any folder" to mean the whole project.
  return readdirSync(/* turbopackIgnore: true */ dir)
    .filter((f) => f.endsWith(".md"))
    .map((f) => parseGuide(f.slice(0, -3), readFileSync(/* turbopackIgnore: true */ join(/* turbopackIgnore: true */ dir, f), "utf8")))
    .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

/** The guides that may be listed and put in the sitemap, with their `date` and `updated`. */
export function publishedGuides(dir = DIR): Guide[] {
  return allGuides(dir).filter((g) => !g.draft);
}

/** The guides that have an address. Drafts can be read in development and are a 404 in production. */
export function visibleGuides(dir = DIR, production = process.env.NODE_ENV === "production"): Guide[] {
  return production ? publishedGuides(dir) : allGuides(dir);
}

// The files are our own, checked into the repository, so the HTML is not sanitised.
export const guideHtml = (markdown: string) => marked.parse(markdown, { async: false });
export const inlineHtml = (markdown: string) => marked.parseInline(markdown, { async: false });
