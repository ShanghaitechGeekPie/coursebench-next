import type { Course } from "@/types";

export const UNCATEGORIZED_LABEL = "未分类";

export type SearchPrefixKind = "cat" | "sem" | "teacher";

export interface CategoryStat {
  name: string;
  count: number;
  isUncategorized: boolean;
}

export interface FacetStat {
  name: string;
  count: number;
}

export interface CourseSearchIndexSets {
  categoriesLower: Set<string>;
  semestersLower: Set<string>;
  teachersLower: Set<string>;
}

export interface ParsedCourseSearch {
  /** Category filter terms from `cat:` / `category:` / `类:` / `类别:` (OR semantics). */
  categoryTerms: string[];
  /** Semester filter terms from `sem:` / `semester:` / `学期:` (OR semantics). */
  semesterTerms: string[];
  /** Teacher filter terms from `teacher:` / `tea:` / `老师:` / `教师:` (OR semantics). */
  teacherTerms: string[];
  /** General full-text keywords (AND semantics). */
  keywords: string[];
}

export interface ActiveSearchToken {
  start: number;
  end: number;
  raw: string;
  prefixKind: SearchPrefixKind | null;
  /** Text after prefix colon when `prefixKind` is non-null; otherwise raw token. */
  query: string;
}

const PREFIX_PATTERNS: { kind: SearchPrefixKind; re: RegExp }[] = [
  { kind: "cat", re: /^(?:cat|category|类|类别)[:：](.*)$/i },
  { kind: "sem", re: /^(?:sem|semester|学期)[:：](.*)$/i },
  { kind: "teacher", re: /^(?:teacher|tea|老师|教师)[:：](.*)$/i },
];

export function getCourseCategoryLabel(category?: string | null): string {
  const trimmed = category?.trim();
  return trimmed ? trimmed : UNCATEGORIZED_LABEL;
}

function getCourseSemesters(course: Course): string[] {
  if (course.semesters && course.semesters.length > 0) {
    return course.semesters;
  }
  const latest = course.latest_semester?.trim();
  return latest ? [latest] : [];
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

/**
 * Dynamically aggregates offered semesters across all courses, sorted newest first.
 */
export function buildSemesterStats(courses: Course[]): FacetStat[] {
  const counts = new Map<string, number>();

  for (const c of courses) {
    for (const sem of getCourseSemesters(c)) {
      counts.set(sem, (counts.get(sem) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.name.localeCompare(a.name));
}

/**
 * Dynamically aggregates teacher course counts across all courses.
 */
export function buildTeacherStats(courses: Course[]): FacetStat[] {
  const counts = new Map<string, number>();

  for (const c of courses) {
    if (!c.teachers) continue;
    for (const t of c.teachers) {
      const name = t.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));
}

export function buildCourseSearchIndexSets(
  courses: Course[],
): CourseSearchIndexSets {
  const categoriesLower = new Set<string>();
  const semestersLower = new Set<string>();
  const teachersLower = new Set<string>();

  for (const c of courses) {
    const cat = c.category?.trim();
    if (cat) categoriesLower.add(cat.toLowerCase());

    for (const sem of getCourseSemesters(c)) {
      semestersLower.add(sem.toLowerCase());
    }

    if (c.teachers) {
      for (const t of c.teachers) {
        const name = t.trim();
        if (name) teachersLower.add(name.toLowerCase());
      }
    }
  }

  return { categoriesLower, semestersLower, teachersLower };
}

interface RawTokenSpan {
  start: number;
  end: number;
  raw: string;
}

/**
 * Splits a search string into whitespace-delimited tokens while keeping
 * quoted segments (e.g. `teacher:"Andrew James Gormley"`) intact as a single token.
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

function matchPrefix(raw: string): { kind: SearchPrefixKind; rest: string } | null {
  for (const p of PREFIX_PATTERNS) {
    const m = raw.match(p.re);
    if (m) return { kind: p.kind, rest: m[1] };
  }
  return null;
}

export function parseCourseSearchQuery(input: string): ParsedCourseSearch {
  const categoryTerms: string[] = [];
  const semesterTerms: string[] = [];
  const teacherTerms: string[] = [];
  const keywords: string[] = [];

  for (const token of scanTokens(input)) {
    const matched = matchPrefix(token.raw);
    if (matched) {
      const val = stripQuotes(matched.rest);
      if (!val) continue;
      if (matched.kind === "cat") categoryTerms.push(val);
      else if (matched.kind === "sem") semesterTerms.push(val);
      else if (matched.kind === "teacher") teacherTerms.push(val);
    } else {
      const val = stripQuotes(token.raw);
      if (val) keywords.push(val.toLowerCase());
    }
  }

  return { categoryTerms, semesterTerms, teacherTerms, keywords };
}

/**
 * Evaluates whether a course matches the search bar query.
 * - Regex mode tests name / code / name_en / category / teachers / semesters.
 * - Normal mode supports `cat:`, `sem:`, `teacher:`/`tea:` prefix tokens
 *   (OR within each prefix group, AND across groups & general keywords).
 */
export function matchesCourseSearch(
  course: Course,
  rawQuery: string,
  isRegexp: boolean,
  indexSets: CourseSearchIndexSets,
): boolean {
  if (!rawQuery.trim()) return true;

  const semesters = getCourseSemesters(course);
  const teachers = course.teachers ?? [];

  if (isRegexp) {
    try {
      const regex = new RegExp(rawQuery, "i");
      return (
        regex.test(course.name) ||
        regex.test(course.code) ||
        (course.name_en ? regex.test(course.name_en) : false) ||
        (course.category ? regex.test(course.category) : false) ||
        teachers.some((t) => regex.test(t)) ||
        semesters.some((s) => regex.test(s))
      );
    } catch {
      return true;
    }
  }

  const { categoryTerms, semesterTerms, teacherTerms, keywords } =
    parseCourseSearchQuery(rawQuery);

  if (categoryTerms.length > 0) {
    const rawCat = (course.category || "").trim();
    const rawCatLower = rawCat.toLowerCase();

    const matchedAnyCategory = categoryTerms.some((term) => {
      const termLower = term.toLowerCase();
      if (term === UNCATEGORIZED_LABEL) {
        return rawCat === "";
      }
      if (!rawCatLower) return false;
      if (indexSets.categoriesLower.has(termLower)) {
        return rawCatLower === termLower;
      }
      return rawCatLower.includes(termLower);
    });

    if (!matchedAnyCategory) return false;
  }

  if (semesterTerms.length > 0) {
    if (semesters.length === 0) return false;
    const semsLower = semesters.map((s) => s.toLowerCase());

    const matchedAnySem = semesterTerms.some((term) => {
      const termLower = term.toLowerCase();
      if (indexSets.semestersLower.has(termLower)) {
        return semsLower.includes(termLower);
      }
      return semsLower.some((s) => s.includes(termLower));
    });

    if (!matchedAnySem) return false;
  }

  if (teacherTerms.length > 0) {
    if (teachers.length === 0) return false;
    const teachersLower = teachers.map((t) => t.toLowerCase());

    const matchedAnyTeacher = teacherTerms.some((term) => {
      const termLower = term.toLowerCase();
      if (indexSets.teachersLower.has(termLower)) {
        return teachersLower.includes(termLower);
      }
      return teachersLower.some((t) => t.includes(termLower));
    });

    if (!matchedAnyTeacher) return false;
  }

  if (keywords.length > 0) {
    const name = course.name.toLowerCase();
    const nameEn = (course.name_en || "").toLowerCase();
    const code = course.code.toLowerCase();
    const category = (course.category || "").toLowerCase();
    const teachersJoined = teachers.join(" ").toLowerCase();
    const semestersJoined = semesters.join(" ").toLowerCase();

    return keywords.every(
      (kw) =>
        name.includes(kw) ||
        nameEn.includes(kw) ||
        code.includes(kw) ||
        category.includes(kw) ||
        teachersJoined.includes(kw) ||
        semestersJoined.includes(kw),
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
      const matched = matchPrefix(token.raw);
      if (matched) {
        return {
          start: token.start,
          end: token.end,
          raw: token.raw,
          prefixKind: matched.kind,
          query: stripQuotes(matched.rest),
        };
      }
      return {
        start: token.start,
        end: token.end,
        raw: token.raw,
        prefixKind: null,
        query: stripQuotes(token.raw),
      };
    }
  }

  return {
    start: safeCursor,
    end: safeCursor,
    raw: "",
    prefixKind: null,
    query: "",
  };
}

export function formatPrefixedToken(
  prefix: SearchPrefixKind,
  value: string,
): string {
  return /\s/.test(value) ? `${prefix}:"${value}"` : `${prefix}:${value}`;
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
