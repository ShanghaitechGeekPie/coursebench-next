import type { Course } from "@/types";

export const UNCATEGORIZED_LABEL = "未分类";

export interface CategoryStat {
  name: string;
  count: number;
  isUncategorized: boolean;
}

export interface ParsedCourseSearch {
  /** Category filter terms extracted from `cat:` / `category:` / `类:` / `类别:` tokens (OR semantics). */
  categoryTerms: string[];
  /** General full-text keywords (AND semantics). */
  keywords: string[];
}

export interface ActiveSearchToken {
  start: number;
  end: number;
  raw: string;
  isCategoryPrefix: boolean;
  /** Text after `cat:` when `isCategoryPrefix` is true; otherwise the raw token itself. */
  query: string;
}

const CATEGORY_PREFIX_RE = /^(?:cat|category|类|类别)[:：](.*)$/i;

export function getCourseCategoryLabel(category?: string | null): string {
  const trimmed = category?.trim();
  return trimmed ? trimmed : UNCATEGORIZED_LABEL;
}

/**
 * Dynamically aggregates raw `category` counts from courses (no manual grouping).
 * Sorted by count descending, with `未分类` placed at the end.
 */
export function buildCategoryStats(courses: Course[]): CategoryStat[] {
  const counts = new Map<string, number>();

  for (const c of courses) {
    const label = getCourseCategoryLabel(c.category);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([name, count]) => ({
      name,
      count,
      isUncategorized: name === UNCATEGORIZED_LABEL,
    }))
    .sort((a, b) => {
      if (a.isUncategorized !== b.isUncategorized) {
        return a.isUncategorized ? 1 : -1;
      }
      return b.count - a.count || a.name.localeCompare(b.name, "zh-CN");
    });
}

interface RawTokenSpan {
  start: number;
  end: number;
  raw: string;
}

/**
 * Splits a search string into whitespace-delimited tokens while keeping
 * quoted segments (e.g. `cat:"foo bar"`) intact as a single token.
 */
function scanTokens(input: string): RawTokenSpan[] {
  const tokens: RawTokenSpan[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    while (i < len && /\s/.test(input[i])) i++;
    if (i >= len) break;

    const start = i;
    let quote: string | null = null;

    while (i < len) {
      const ch = input[i];
      if (quote) {
        if (ch === quote) quote = null;
        i++;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
      } else if (/\s/.test(ch)) {
        break;
      } else {
        i++;
      }
    }

    tokens.push({ start, end: i, raw: input.slice(start, i) });
  }

  return tokens;
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
    return trimmed.slice(1).trim();
  }
  return trimmed;
}

export function parseCourseSearchQuery(input: string): ParsedCourseSearch {
  const categoryTerms: string[] = [];
  const keywords: string[] = [];

  for (const token of scanTokens(input)) {
    const match = token.raw.match(CATEGORY_PREFIX_RE);
    if (match) {
      const val = stripQuotes(match[1]);
      if (val) categoryTerms.push(val);
    } else {
      const val = stripQuotes(token.raw);
      if (val) keywords.push(val.toLowerCase());
    }
  }

  return { categoryTerms, keywords };
}

/**
 * Evaluates whether a course matches the search bar query.
 * - Regex mode preserves direct regex testing across name/code/name_en/category.
 * - Normal mode supports `cat:` / `类:` category prefix tokens (OR among multiple
 *   category tokens; exact match when term equals a known raw category, otherwise
 *   substring match) combined with space-separated keywords (AND).
 */
export function matchesCourseSearch(
  course: Course,
  rawQuery: string,
  isRegexp: boolean,
  knownCategoriesLower: Set<string>,
): boolean {
  if (!rawQuery.trim()) return true;

  if (isRegexp) {
    try {
      const regex = new RegExp(rawQuery, "i");
      return (
        regex.test(course.name) ||
        regex.test(course.code) ||
        (course.name_en ? regex.test(course.name_en) : false) ||
        (course.category ? regex.test(course.category) : false)
      );
    } catch {
      return true;
    }
  }

  const { categoryTerms, keywords } = parseCourseSearchQuery(rawQuery);

  if (categoryTerms.length > 0) {
    const rawCat = (course.category || "").trim();
    const rawCatLower = rawCat.toLowerCase();

    const matchedAnyCategory = categoryTerms.some((term) => {
      const termLower = term.toLowerCase();
      if (term === UNCATEGORIZED_LABEL) {
        return rawCat === "";
      }
      if (!rawCatLower) return false;
      if (knownCategoriesLower.has(termLower)) {
        return rawCatLower === termLower;
      }
      return rawCatLower.includes(termLower);
    });

    if (!matchedAnyCategory) return false;
  }

  if (keywords.length > 0) {
    const name = course.name.toLowerCase();
    const nameEn = (course.name_en || "").toLowerCase();
    const code = course.code.toLowerCase();
    const category = (course.category || "").toLowerCase();

    return keywords.every(
      (kw) =>
        name.includes(kw) ||
        nameEn.includes(kw) ||
        code.includes(kw) ||
        category.includes(kw),
    );
  }

  return true;
}

/**
 * Finds the active token at `cursorPos` for search bar autocomplete.
 */
export function getActiveSearchToken(
  input: string,
  cursorPos: number,
): ActiveSearchToken {
  const safeCursor = Math.max(0, Math.min(cursorPos, input.length));
  const tokens = scanTokens(input);

  for (const token of tokens) {
    if (safeCursor >= token.start && safeCursor <= token.end) {
      const match = token.raw.match(CATEGORY_PREFIX_RE);
      if (match) {
        return {
          start: token.start,
          end: token.end,
          raw: token.raw,
          isCategoryPrefix: true,
          query: stripQuotes(match[1]),
        };
      }
      return {
        start: token.start,
        end: token.end,
        raw: token.raw,
        isCategoryPrefix: false,
        query: stripQuotes(token.raw),
      };
    }
  }

  return {
    start: safeCursor,
    end: safeCursor,
    raw: "",
    isCategoryPrefix: false,
    query: "",
  };
}

export function formatCategoryToken(categoryName: string): string {
  return /\s/.test(categoryName) ? `cat:"${categoryName}"` : `cat:${categoryName}`;
}

export function replaceSearchToken(
  input: string,
  start: number,
  end: number,
  replacement: string,
  appendTrailingSpace = true,
): { nextValue: string; nextCursor: number } {
  const before = input.slice(0, start);
  const after = input.slice(end);
  const needsLeadingSpace = before.length > 0 && !/\s$/.test(before);
  const needsTrailingSpace =
    appendTrailingSpace && (after.length === 0 || !/^\s/.test(after));

  const prefix = needsLeadingSpace ? `${before} ` : before;
  const inserted = needsTrailingSpace ? `${replacement} ` : replacement;
  const nextValue = `${prefix}${inserted}${after}`;
  const nextCursor = prefix.length + inserted.length;

  return { nextValue, nextCursor };
}
