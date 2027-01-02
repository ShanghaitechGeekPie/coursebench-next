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

export interface CommittedSearchToken {
  kind: SearchPrefixKind;
  value: string;
}

export interface FilterTokenValidation {
  valid: boolean;
  canonicalValue: string;
  displayLabel: string;
  rawTooltip: string;
  errorMessage?: string;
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

export interface SeasonStat {
  code: "1" | "2" | "3";
  value: "秋" | "春" | "夏";
  displayLabel: string;
  secondaryLabel: string;
  count: number;
}

const SEASON_META: Record<
  "1" | "2" | "3",
  {
    value: "秋" | "春" | "夏";
    displayLabel: string;
    secondaryLabel: string;
    aliases: string[];
  }
> = {
  "1": {
    value: "秋",
    displayLabel: "秋学期",
    secondaryLabel: "所有秋季学期",
    aliases: ["秋", "秋季", "秋学期", "秋季学期", "fall", "autumn"],
  },
  "2": {
    value: "春",
    displayLabel: "春学期",
    secondaryLabel: "所有春季学期",
    aliases: ["春", "春季", "春学期", "春季学期", "spring"],
  },
  "3": {
    value: "夏",
    displayLabel: "夏学期",
    secondaryLabel: "所有夏季学期",
    aliases: ["夏", "夏季", "夏学期", "夏季学期", "summer"],
  },
};

/**
 * Parses a year-agnostic season token (`秋` / `春` / `夏` / `秋学期` / `fall` etc.)
 * into its ELRC term suffix `"1" | "2" | "3"`.
 */
export function parseSemesterSeason(raw: string): "1" | "2" | "3" | null {
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!normalized) return null;
  for (const [code, meta] of Object.entries(SEASON_META) as [
    "1" | "2" | "3",
    (typeof SEASON_META)["1"],
  ][]) {
    if (meta.aliases.includes(normalized)) return code;
  }
  return null;
}

/**
 * Normalizes friendly semester shorthands into canonical form:
 * - `2026秋` / `2026 秋` / `2026秋季` -> `2026-2027-1`
 * - `2027春` / `2027 春` / `2027春季` -> `2026-2027-2`
 * - `2027夏` / `2027 夏` / `2027夏季` -> `2026-2027-3`
 * - `秋` / `秋季` / `秋学期` / `fall` -> `秋` (same for 春 / 夏)
 */
export function normalizeSemesterInput(raw: string): string {
  const trimmed = raw.trim();
  const seasonCode = parseSemesterSeason(trimmed);
  if (seasonCode) {
    return SEASON_META[seasonCode].value;
  }
  const zhMatch = trimmed.match(/^(\d{4})\s*([秋春夏])(?:季)?(?:学期)?$/);
  if (zhMatch) {
    const year = Number(zhMatch[1]);
    const season = zhMatch[2];
    if (season === "秋") return `${year}-${year + 1}-1`;
    if (season === "春") return `${year - 1}-${year}-2`;
    if (season === "夏") return `${year - 1}-${year}-3`;
  }
  return trimmed;
}

/**
 * Formats canonical semester codes into concise human-friendly labels:
 * - `秋` / `春` / `夏` -> `秋学期` / `春学期` / `夏学期`
 * - `2026-2027-1` -> `2026 秋`
 * - `2026-2027-2` -> `2027 春`
 * - `2026-2027-3` -> `2027 夏`
 * - `2026-2027` -> `2026-2027 学年`
 */
export function formatSemesterDisplay(raw: string): string {
  const normalized = normalizeSemesterInput(raw);
  const seasonCode = parseSemesterSeason(normalized);
  if (seasonCode) {
    return SEASON_META[seasonCode].displayLabel;
  }
  const full = normalized.match(/^(\d{4})-(\d{4})-([123])$/);
  if (full) {
    const startYear = Number(full[1]);
    const endYear = Number(full[2]);
    const term = full[3];
    if (endYear === startYear + 1) {
      if (term === "1") return `${startYear} 秋`;
      if (term === "2") return `${endYear} 春`;
      return `${endYear} 夏`;
    }
  }
  const yearRange = normalized.match(/^(\d{4})-(\d{4})$/);
  if (yearRange && Number(yearRange[2]) === Number(yearRange[1]) + 1) {
    return `${yearRange[1]}-${yearRange[2]} 学年`;
  }
  return normalized;
}

/**
 * Validates a structured filter token (`cat:` / `sem:` / `teacher:`) both
 * syntactically and against the loaded course catalog.
 */
export function validateFilterToken(
  kind: SearchPrefixKind,
  rawValue: string,
  indexSets: CourseSearchIndexSets,
  isDataLoaded: boolean,
): FilterTokenValidation {
  const trimmed = rawValue.trim();

  if (kind === "sem") {
    const canonical = normalizeSemesterInput(trimmed);
    const seasonCode = parseSemesterSeason(canonical);
    if (seasonCode) {
      const meta = SEASON_META[seasonCode];
      const rawTooltip = `学期：${meta.secondaryLabel}`;
      if (isDataLoaded) {
        let matched = false;
        for (const s of indexSets.semestersLower) {
          if (s.endsWith(`-${seasonCode}`)) {
            matched = true;
            break;
          }
        }
        if (!matched) {
          return {
            valid: false,
            canonicalValue: meta.value,
            displayLabel: meta.displayLabel,
            rawTooltip,
            errorMessage: `未找到${meta.secondaryLabel}的开课记录`,
          };
        }
      }
      return {
        valid: true,
        canonicalValue: meta.value,
        displayLabel: meta.displayLabel,
        rawTooltip,
      };
    }

    const displayLabel = formatSemesterDisplay(canonical);
    const rawTooltip =
      displayLabel !== canonical
        ? `学期：${canonical}`
        : `学期：${displayLabel}`;

    // Syntactic check for full `YYYY-YYYY-T` or `YYYY-YYYY` forms
    const fullLike = canonical.match(/^(\d{4})-(\d{4})-(\d+)$/);
    if (fullLike) {
      const start = Number(fullLike[1]);
      const end = Number(fullLike[2]);
      const term = fullLike[3];
      if (end !== start + 1 || !["1", "2", "3"].includes(term)) {
        return {
          valid: false,
          canonicalValue: canonical,
          displayLabel: canonical,
          rawTooltip,
          errorMessage: `学期格式无效（应如 2026-2027-1、2026秋 或 秋）`,
        };
      }
    }

    const rangeLike = canonical.match(/^(\d{4})-(\d{4})$/);
    if (rangeLike && Number(rangeLike[2]) !== Number(rangeLike[1]) + 1) {
      return {
        valid: false,
        canonicalValue: canonical,
        displayLabel: canonical,
        rawTooltip,
        errorMessage: `学年范围无效（应为连续两年，如 2026-2027）`,
      };
    }

    // Reject obviously malformed semester tokens (must contain digits if not a season)
    if (!/\d/.test(canonical)) {
      return {
        valid: false,
        canonicalValue: canonical,
        displayLabel: canonical,
        rawTooltip,
        errorMessage: `学期格式无效（应如 2026-2027-1、2026秋 或 秋/春/夏）`,
      };
    }

    if (isDataLoaded) {
      const lower = canonical.toLowerCase();
      let matched = false;
      for (const s of indexSets.semestersLower) {
        if (s === lower || s.includes(lower)) {
          matched = true;
          break;
        }
      }
      if (!matched) {
        return {
          valid: false,
          canonicalValue: canonical,
          displayLabel,
          rawTooltip,
          errorMessage: `未找到匹配 “${trimmed}” 的开课学期`,
        };
      }
    }

    return {
      valid: true,
      canonicalValue: canonical,
      displayLabel,
      rawTooltip,
    };
  }

  if (kind === "cat") {
    const rawTooltip = `分类：${trimmed}`;
    if (trimmed === UNCATEGORIZED_LABEL) {
      return {
        valid: true,
        canonicalValue: trimmed,
        displayLabel: trimmed,
        rawTooltip,
      };
    }
    if (isDataLoaded) {
      const lower = trimmed.toLowerCase();
      let matched = false;
      for (const c of indexSets.categoriesLower) {
        if (c === lower || c.includes(lower)) {
          matched = true;
          break;
        }
      }
      if (!matched) {
        return {
          valid: false,
          canonicalValue: trimmed,
          displayLabel: trimmed,
          rawTooltip,
          errorMessage: `未找到匹配 “${trimmed}” 的分类`,
        };
      }
    }
    return {
      valid: true,
      canonicalValue: trimmed,
      displayLabel: trimmed,
      rawTooltip,
    };
  }

  // teacher
  const rawTooltip = `老师：${trimmed}`;
  if (isDataLoaded) {
    const lower = trimmed.toLowerCase();
    let matched = false;
    for (const t of indexSets.teachersLower) {
      if (t === lower || t.includes(lower)) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      return {
        valid: false,
        canonicalValue: trimmed,
        displayLabel: trimmed,
        rawTooltip,
        errorMessage: `未找到匹配 “${trimmed}” 的授课老师`,
      };
    }
  }
  return {
    valid: true,
    canonicalValue: trimmed,
    displayLabel: trimmed,
    rawTooltip,
  };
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
 * Dynamically aggregates generic season (`秋`/`春`/`夏`) course counts across all years.
 */
export function buildSeasonStats(courses: Course[]): SeasonStat[] {
  const counts: Record<"1" | "2" | "3", number> = { "1": 0, "2": 0, "3": 0 };

  for (const c of courses) {
    const seen = new Set<"1" | "2" | "3">();
    for (const sem of getCourseSemesters(c)) {
      if (sem.endsWith("-1")) seen.add("1");
      else if (sem.endsWith("-2")) seen.add("2");
      else if (sem.endsWith("-3")) seen.add("3");
    }
    for (const code of seen) counts[code]++;
  }

  return (["1", "2", "3"] as const)
    .filter((code) => counts[code] > 0)
    .map((code) => ({
      code,
      value: SEASON_META[code].value,
      displayLabel: SEASON_META[code].displayLabel,
      secondaryLabel: SEASON_META[code].secondaryLabel,
      count: counts[code],
    }));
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
  hasUnclosedQuote: boolean;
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

    tokens.push({
      start,
      end: i,
      raw: input.slice(start, i),
      hasUnclosedQuote: quote !== null,
    });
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

function matchPrefix(
  raw: string,
): { kind: SearchPrefixKind; rest: string } | null {
  for (const p of PREFIX_PATTERNS) {
    const m = raw.match(p.re);
    if (m) return { kind: p.kind, rest: m[1] };
  }
  return null;
}

/**
 * Extracts completed prefix tokens from a draft input string into structured
 * chips while preserving remaining plain text.
 * - When `commitTrailing` is false: only tokens followed by whitespace AND
 *   strictly before `cursorPos` (when provided) are promoted, so editing a
 *   token in front of other text does not prematurely re-badge it.
 * - When `commitTrailing` is true: all non-empty prefix tokens (including at end) are promoted.
 */
export function extractPrefixTokens(
  input: string,
  commitTrailing: boolean,
  cursorPos?: number,
): { extracted: CommittedSearchToken[]; remainingDraft: string } {
  const tokens = scanTokens(input);
  const extracted: CommittedSearchToken[] = [];
  const keepSpans: RawTokenSpan[] = [];

  for (const tok of tokens) {
    const matched = matchPrefix(tok.raw);
    const hasTrailingSpace = tok.end < input.length && /\s/.test(input[tok.end]);
    const cursorMovedPastToken =
      cursorPos === undefined || cursorPos > tok.end;
    const shouldPromote =
      matched !== null &&
      !tok.hasUnclosedQuote &&
      (commitTrailing || (hasTrailingSpace && cursorMovedPastToken));

    if (shouldPromote) {
      const val = stripQuotes(matched.rest);
      if (val) {
        const canonical =
          matched.kind === "sem" ? normalizeSemesterInput(val) : val;
        extracted.push({ kind: matched.kind, value: canonical });
        continue;
      }
    }

    keepSpans.push(tok);
  }

  if (extracted.length === 0) {
    return { extracted: [], remainingDraft: input };
  }

  const hadTrailingSpace = /\s$/.test(input);
  let remaining = keepSpans.map((s) => s.raw).join(" ");
  if (remaining && hadTrailingSpace && !commitTrailing) {
    remaining += " ";
  }

  return { extracted, remainingDraft: remaining };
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
      else if (matched.kind === "sem") {
        semesterTerms.push(normalizeSemesterInput(val));
      } else if (matched.kind === "teacher") teacherTerms.push(val);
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
      const seasonCode = parseSemesterSeason(term);
      if (seasonCode) {
        return semsLower.some((s) => s.endsWith(`-${seasonCode}`));
      }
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

export function serializeSearchTokens(
  tokens: CommittedSearchToken[],
  draft: string,
): string {
  const parts = tokens.map((t) => formatPrefixedToken(t.kind, t.value));
  const trimmedDraft = draft.trimStart();
  if (trimmedDraft) parts.push(trimmedDraft);
  return parts.join(" ");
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
