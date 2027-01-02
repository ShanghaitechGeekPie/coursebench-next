"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import useSWR from "swr";
import Box from "@mui/material/Box";
import InputBase from "@mui/material/InputBase";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Popper from "@mui/material/Popper";
import Paper from "@mui/material/Paper";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import Typography from "@mui/material/Typography";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import ClickAwayListener from "@mui/material/ClickAwayListener";
import { useTheme } from "@mui/material/styles";
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import RegexIcon from "@mui/icons-material/DataObject";
import LocalOfferOutlinedIcon from "@mui/icons-material/LocalOfferOutlined";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import PersonOutlinedIcon from "@mui/icons-material/PersonOutlined";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutlineOutlined";

import { fetcher } from "@/lib/fetcher";
import { useSearch, useSearchDispatch } from "@/contexts/SearchContext";
import {
  buildCategoryStats,
  buildCourseSearchIndexSets,
  buildSeasonStats,
  buildSemesterStats,
  buildTeacherStats,
  extractPrefixTokens,
  formatPrefixedToken,
  formatSemesterDisplay,
  getActiveSearchToken,
  normalizeSemesterInput,
  parseSemesterSeason,
  replaceSearchToken,
  serializeSearchTokens,
  validateFilterToken,
  type CommittedSearchToken,
  type SearchPrefixKind,
} from "@/utils";
import type { ApiResponse, Course } from "@/types";

interface CourseSearchBarProps {
  enabled: boolean;
}

type SearchCandidate =
  | {
      kind: "prefix";
      key: string;
      prefixKind: SearchPrefixKind;
      label: string;
      description: string;
      examples: { raw: string; display: string }[];
      insertText: string;
    }
  | {
      kind: "value";
      key: string;
      prefixKind: SearchPrefixKind;
      value: string;
      displayLabel: string;
      secondaryLabel?: string;
      count: number;
      muted?: boolean;
    };

const MAX_TEACHER_CANDIDATES = 30;

function mergeUniqueTokens(
  existing: CommittedSearchToken[],
  incoming: CommittedSearchToken[],
): CommittedSearchToken[] {
  if (incoming.length === 0) return existing;
  const result = [...existing];
  for (const item of incoming) {
    const dup = result.some(
      (t) =>
        t.kind === item.kind &&
        t.value.toLowerCase() === item.value.toLowerCase(),
    );
    if (!dup) result.push(item);
  }
  return result;
}

function PrefixIcon({
  kind,
  muted,
  size = 18,
  color,
  className,
}: {
  kind: SearchPrefixKind;
  muted?: boolean;
  size?: number;
  color?: string;
  className?: string;
}) {
  const sx = {
    fontSize: size,
    color: color ?? (muted ? "text.disabled" : "action.active"),
    flexShrink: 0,
  };
  if (kind === "sem") {
    return <CalendarMonthOutlinedIcon className={className} sx={sx} />;
  }
  if (kind === "teacher") {
    return <PersonOutlinedIcon className={className} sx={sx} />;
  }
  return <LocalOfferOutlinedIcon className={className} sx={sx} />;
}

export default function CourseSearchBar({ enabled }: CourseSearchBarProps) {
  const theme = useTheme();
  const { keys, isRegexp } = useSearch();
  const searchDispatch = useSearchDispatch();

  const { data } = useSWR<ApiResponse<Course[]>>(
    enabled ? "/v1/course/all" : null,
    fetcher,
  );

  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isComposingRef = useRef(false);

  const [committedTokens, setCommittedTokens] = useState<
    CommittedSearchToken[]
  >(() => (isRegexp ? [] : extractPrefixTokens(keys, true).extracted));
  const [draftText, setDraftText] = useState<string>(() =>
    isRegexp ? keys : extractPrefixTokens(keys, true).remainingDraft,
  );

  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [cursorPos, setCursorPos] = useState(0);
  const [manualActiveIndex, setManualActiveIndex] = useState<number | null>(
    null,
  );

  useEffect(() => {
    if (!containerEl) return;
    const updateWidth = () => {
      setContainerWidth(containerEl.getBoundingClientRect().width);
    };
    updateWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(containerEl);
    return () => observer.disconnect();
  }, [containerEl]);

  const courses = useMemo(() => data?.data ?? [], [data]);
  const isDataLoaded = courses.length > 0;
  const categoryStats = useMemo(() => buildCategoryStats(courses), [courses]);
  const seasonStats = useMemo(() => buildSeasonStats(courses), [courses]);
  const semesterStats = useMemo(() => buildSemesterStats(courses), [courses]);
  const teacherStats = useMemo(() => buildTeacherStats(courses), [courses]);
  const searchIndexSets = useMemo(
    () => buildCourseSearchIndexSets(courses),
    [courses],
  );

  const commitState = (
    nextTokens: CommittedSearchToken[],
    nextDraft: string,
  ) => {
    setCommittedTokens(nextTokens);
    setDraftText(nextDraft);
    const serialized = serializeSearchTokens(nextTokens, nextDraft);
    searchDispatch({ type: "SET_KEYS", payload: serialized });
  };

  const syntaxExamples = useMemo(() => {
    const catValues = categoryStats
      .filter((s) => !s.isUncategorized)
      .slice(0, 2)
      .map((s) => s.name);
    const semValues = semesterStats.slice(0, 2).map((s) => s.name);
    const teacherValues = teacherStats.slice(0, 2).map((s) => s.name);

    const cats = catValues.length > 0 ? catValues : ["专业选修", "专业必修"];
    const sems = [
      semValues[0] ?? "2026-2027-1",
      "秋",
      "春",
    ];
    const teachers =
      teacherValues.length > 0 ? teacherValues : ["杨华", "廖树林"];

    return {
      cat: cats.map((v) => ({ raw: v, display: formatPrefixedToken("cat", v) })),
      sem: sems.map((v) => ({ raw: v, display: formatPrefixedToken("sem", v) })),
      teacher: teachers.map((v) => ({
        raw: v,
        display: formatPrefixedToken("teacher", v),
      })),
    };
  }, [categoryStats, semesterStats, teacherStats]);

  const activeToken = useMemo(
    () => getActiveSearchToken(draftText, cursorPos),
    [draftText, cursorPos],
  );

  const { mode, headerText, candidates } = useMemo((): {
    mode: "none" | "prefix-value" | "guide" | "suggest";
    headerText: string;
    candidates: SearchCandidate[];
  } => {
    if (isRegexp) {
      return { mode: "none", headerText: "", candidates: [] };
    }

    const q = activeToken.query.trim().toLowerCase();

    // Case 1: explicit prefix (`cat:` / `sem:` / `teacher:`)
    if (activeToken.prefixKind === "cat") {
      const matched = categoryStats
        .filter((s) => !q || s.name.toLowerCase().includes(q))
        .sort((a, b) => {
          if (q) {
            const aStarts = a.name.toLowerCase().startsWith(q);
            const bStarts = b.name.toLowerCase().startsWith(q);
            if (aStarts !== bStarts) return aStarts ? -1 : 1;
          }
          if (a.isUncategorized !== b.isUncategorized) {
            return a.isUncategorized ? 1 : -1;
          }
          return b.count - a.count || a.name.localeCompare(b.name, "zh-CN");
        });

      return {
        mode: "prefix-value",
        headerText: q
          ? `分类匹配 (${matched.length})`
          : `按分类筛选 (${matched.length})`,
        candidates: matched.map((s) => ({
          kind: "value",
          key: `cat:${s.name}`,
          prefixKind: "cat",
          value: s.name,
          displayLabel: s.name,
          count: s.count,
          muted: s.isUncategorized,
        })),
      };
    }

    if (activeToken.prefixKind === "sem") {
      const normalizedQ = normalizeSemesterInput(activeToken.query).toLowerCase();
      const seasonCodeQ = parseSemesterSeason(activeToken.query);

      const matchedSeasons = seasonStats.filter((s) => {
        if (!q) return true;
        if (seasonCodeQ) return s.code === seasonCodeQ;
        return (
          s.value.includes(q) ||
          s.displayLabel.toLowerCase().includes(q) ||
          s.secondaryLabel.toLowerCase().includes(q) ||
          (s.code === "1" && ("fall".startsWith(q) || "autumn".startsWith(q))) ||
          (s.code === "2" && "spring".startsWith(q)) ||
          (s.code === "3" && "summer".startsWith(q))
        );
      });

      const matchedSems = semesterStats.filter((s) => {
        if (!q) return true;
        if (seasonCodeQ) return s.name.endsWith(`-${seasonCodeQ}`);
        const pretty = formatSemesterDisplay(s.name).toLowerCase();
        const compactPretty = pretty.replace(/\s+/g, "");
        return (
          s.name.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(normalizedQ) ||
          pretty.includes(q) ||
          compactPretty.includes(q.replace(/\s+/g, ""))
        );
      });

      const seasonCandidates: SearchCandidate[] = matchedSeasons.map((s) => ({
        kind: "value",
        key: `sem:season:${s.value}`,
        prefixKind: "sem",
        value: s.value,
        displayLabel: s.displayLabel,
        secondaryLabel: s.secondaryLabel,
        count: s.count,
      }));

      const semCandidates: SearchCandidate[] = matchedSems.map((s) => ({
        kind: "value",
        key: `sem:${s.name}`,
        prefixKind: "sem",
        value: s.name,
        displayLabel: formatSemesterDisplay(s.name),
        secondaryLabel: s.name,
        count: s.count,
      }));

      const allMatched = [...seasonCandidates, ...semCandidates];

      return {
        mode: "prefix-value",
        headerText: q
          ? `学期匹配 (${allMatched.length})`
          : `按开课学期筛选（支持春/秋/夏或具体学期）`,
        candidates: allMatched,
      };
    }

    if (activeToken.prefixKind === "teacher") {
      const matched = teacherStats
        .filter((s) => !q || s.name.toLowerCase().includes(q))
        .sort((a, b) => {
          if (q) {
            const aStarts = a.name.toLowerCase().startsWith(q);
            const bStarts = b.name.toLowerCase().startsWith(q);
            if (aStarts !== bStarts) return aStarts ? -1 : 1;
          }
          return b.count - a.count || a.name.localeCompare(b.name, "zh-CN");
        });

      const limited = matched.slice(0, MAX_TEACHER_CANDIDATES);

      return {
        mode: "prefix-value",
        headerText:
          matched.length > MAX_TEACHER_CANDIDATES
            ? `按授课老师筛选（显示前 ${MAX_TEACHER_CANDIDATES} / 共 ${matched.length} 位）`
            : `按授课老师筛选 (${matched.length})`,
        candidates: limited.map((s) => ({
          kind: "value",
          key: `teacher:${s.name}`,
          prefixKind: "teacher",
          value: s.name,
          displayLabel: s.name,
          count: s.count,
        })),
      };
    }

    // Case 2: empty active token — show syntax guide with clickable examples
    if (!q) {
      return {
        mode: "guide",
        headerText: "筛选语法",
        candidates: [
          {
            kind: "prefix",
            key: "guide:cat",
            prefixKind: "cat",
            label: "cat:",
            description: "按分类",
            examples: syntaxExamples.cat,
            insertText: "cat:",
          },
          {
            kind: "prefix",
            key: "guide:sem",
            prefixKind: "sem",
            label: "sem:",
            description: "按开课学期",
            examples: syntaxExamples.sem,
            insertText: "sem:",
          },
          {
            kind: "prefix",
            key: "guide:teacher",
            prefixKind: "teacher",
            label: "teacher:",
            description: "按授课老师（可简写 tea:）",
            examples: syntaxExamples.teacher,
            insertText: "teacher:",
          },
        ],
      };
    }

    // Case 3: normal keyword — suggest matching prefixes + categories/semesters/teachers
    const items: SearchCandidate[] = [];

    if ("cat:".startsWith(q) || "category:".startsWith(q)) {
      items.push({
        kind: "prefix",
        key: "prefix:cat",
        prefixKind: "cat",
        label: "cat:",
        description: "按分类",
        examples: syntaxExamples.cat.slice(0, 1),
        insertText: "cat:",
      });
    }
    if ("sem:".startsWith(q) || "semester:".startsWith(q)) {
      items.push({
        kind: "prefix",
        key: "prefix:sem",
        prefixKind: "sem",
        label: "sem:",
        description: "按开课学期",
        examples: syntaxExamples.sem.slice(0, 1),
        insertText: "sem:",
      });
    }
    if ("teacher:".startsWith(q) || "tea:".startsWith(q)) {
      items.push({
        kind: "prefix",
        key: "prefix:teacher",
        prefixKind: "teacher",
        label: "teacher:",
        description: "按授课老师",
        examples: syntaxExamples.teacher.slice(0, 1),
        insertText: "teacher:",
      });
    }

    const matchedCats = categoryStats
      .filter((s) => s.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(q);
        const bStarts = b.name.toLowerCase().startsWith(q);
        if (aStarts !== bStarts) return aStarts ? -1 : 1;
        if (a.isUncategorized !== b.isUncategorized) {
          return a.isUncategorized ? 1 : -1;
        }
        return b.count - a.count;
      })
      .slice(0, 4);

    for (const s of matchedCats) {
      items.push({
        kind: "value",
        key: `cat:${s.name}`,
        prefixKind: "cat",
        value: s.name,
        displayLabel: s.name,
        count: s.count,
        muted: s.isUncategorized,
      });
    }

    const normalizedQ = normalizeSemesterInput(activeToken.query).toLowerCase();
    const seasonCodeQ = parseSemesterSeason(activeToken.query);

    const matchedSeasons = seasonStats.filter((s) => {
      if (seasonCodeQ) return s.code === seasonCodeQ;
      return (
        s.displayLabel.toLowerCase().includes(q) ||
        s.secondaryLabel.toLowerCase().includes(q)
      );
    });

    for (const s of matchedSeasons) {
      items.push({
        kind: "value",
        key: `sem:season:${s.value}`,
        prefixKind: "sem",
        value: s.value,
        displayLabel: s.displayLabel,
        secondaryLabel: s.secondaryLabel,
        count: s.count,
      });
    }

    const matchedSems = semesterStats
      .filter((s) => {
        if (seasonCodeQ) return false;
        const pretty = formatSemesterDisplay(s.name).toLowerCase();
        const compactPretty = pretty.replace(/\s+/g, "");
        return (
          s.name.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(normalizedQ) ||
          pretty.includes(q) ||
          compactPretty.includes(q.replace(/\s+/g, ""))
        );
      })
      .slice(0, 3);

    for (const s of matchedSems) {
      items.push({
        kind: "value",
        key: `sem:${s.name}`,
        prefixKind: "sem",
        value: s.name,
        displayLabel: formatSemesterDisplay(s.name),
        secondaryLabel: s.name,
        count: s.count,
      });
    }

    const matchedTeachers = teacherStats
      .filter((s) => s.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(q);
        const bStarts = b.name.toLowerCase().startsWith(q);
        if (aStarts !== bStarts) return aStarts ? -1 : 1;
        return b.count - a.count;
      })
      .slice(0, 4);

    for (const s of matchedTeachers) {
      items.push({
        kind: "value",
        key: `teacher:${s.name}`,
        prefixKind: "teacher",
        value: s.name,
        displayLabel: s.name,
        count: s.count,
      });
    }

    return {
      mode: "suggest",
      headerText: "快速筛选建议",
      candidates: items,
    };
  }, [
    isRegexp,
    activeToken,
    categoryStats,
    seasonStats,
    semesterStats,
    teacherStats,
    syntaxExamples,
  ]);

  const livePrefixValidation = useMemo(() => {
    if (
      activeToken.prefixKind === null ||
      !activeToken.query.trim() ||
      candidates.length > 0
    ) {
      return null;
    }
    return validateFilterToken(
      activeToken.prefixKind,
      activeToken.query,
      searchIndexSets,
      isDataLoaded,
    );
  }, [activeToken, candidates.length, searchIndexSets, isDataLoaded]);

  const showPopper =
    enabled &&
    open &&
    !isRegexp &&
    Boolean(containerEl) &&
    (candidates.length > 0 || activeToken.prefixKind !== null);

  const effectiveActiveIndex =
    manualActiveIndex !== null && manualActiveIndex < candidates.length
      ? manualActiveIndex
      : activeToken.prefixKind !== null && candidates.length > 0
        ? 0
        : -1;

  const focusInputAt = (pos: number) => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  };

  /** Removes the active token span from draftText and commits it as a badge. */
  const commitBadgeFromActiveSpan = (
    kind: SearchPrefixKind,
    rawValue: string,
    keepOpen = false,
  ) => {
    const canonical = kind === "sem" ? normalizeSemesterInput(rawValue) : rawValue.trim();
    const before = draftText.slice(0, activeToken.start).trimEnd();
    const after = draftText.slice(activeToken.end).trimStart();
    const nextDraft = before && after ? `${before} ${after}` : before || after;

    const nextTokens = mergeUniqueTokens(committedTokens, [
      { kind, value: canonical },
    ]);
    commitState(nextTokens, nextDraft);
    setCursorPos(nextDraft.length);
    setManualActiveIndex(null);
    setOpen(keepOpen);
    focusInputAt(nextDraft.length);
  };

  const insertPrefixIntoDraft = (prefixText: string) => {
    const { nextValue, nextCursor } = replaceSearchToken(
      draftText,
      activeToken.start,
      activeToken.end,
      prefixText,
      false,
    );
    commitState(committedTokens, nextValue);
    setCursorPos(nextCursor);
    setManualActiveIndex(null);
    setOpen(true);
    focusInputAt(nextCursor);
  };

  const applyCandidate = (item: SearchCandidate) => {
    if (item.kind === "prefix") {
      insertPrefixIntoDraft(item.insertText);
    } else {
      commitBadgeFromActiveSpan(item.prefixKind, item.value, false);
    }
  };

  const handleRemoveChip = (index: number) => {
    const nextTokens = committedTokens.filter((_, i) => i !== index);
    commitState(nextTokens, draftText);
    focusInputAt(draftText.length);
  };

  const handleEditChip = (index: number, prepend = false) => {
    const target = committedTokens[index];
    if (!target) return;
    const nextTokens = committedTokens.filter((_, i) => i !== index);
    const editableText = formatPrefixedToken(target.kind, target.value);
    const trimmedDraft = draftText.trim();
    const nextDraft = trimmedDraft
      ? prepend
        ? `${editableText} ${trimmedDraft}`
        : `${trimmedDraft} ${editableText}`
      : editableText;
    const nextCursor = prepend ? editableText.length : nextDraft.length;
    commitState(nextTokens, nextDraft);
    setCursorPos(nextCursor);
    setFocused(true);
    setOpen(true);
    setManualActiveIndex(null);
    focusInputAt(nextCursor);
  };

  const promoteDraftTokens = (text: string, commitTrailing: boolean) => {
    const { extracted, remainingDraft } = extractPrefixTokens(
      text,
      commitTrailing,
    );
    if (extracted.length > 0) {
      const nextTokens = mergeUniqueTokens(committedTokens, extracted);
      commitState(nextTokens, remainingDraft);
      setCursorPos(remainingDraft.length);
      return true;
    }
    return false;
  };

  const handleDraftChange = (val: string, selStart: number | null) => {
    if (isRegexp) {
      searchDispatch({ type: "SET_KEYS", payload: val });
      return;
    }

    if (!isComposingRef.current) {
      const effectivePos = selStart ?? val.length;
      const { extracted, remainingDraft } = extractPrefixTokens(
        val,
        false,
        effectivePos,
      );
      if (extracted.length > 0) {
        const nextTokens = mergeUniqueTokens(committedTokens, extracted);
        commitState(nextTokens, remainingDraft);
        setCursorPos(remainingDraft.length);
        setManualActiveIndex(null);
        setOpen(true);
        focusInputAt(remainingDraft.length);
        return;
      }
    }

    commitState(committedTokens, val);
    setCursorPos(selStart ?? val.length);
    setManualActiveIndex(null);
    setOpen(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isRegexp) return;

    // First Backspace at position 0 unpacks the last badge into editable text
    if (e.key === "Backspace" && committedTokens.length > 0) {
      const el = e.currentTarget;
      if (
        (el.selectionStart ?? 0) === 0 &&
        (el.selectionEnd ?? 0) === 0 &&
        !isComposingRef.current
      ) {
        e.preventDefault();
        handleEditChip(committedTokens.length - 1, true);
        return;
      }
    }

    if (e.key === "Escape" && showPopper) {
      setOpen(false);
      setManualActiveIndex(null);
      return;
    }

    if (e.key === "Enter" && !isComposingRef.current) {
      if (showPopper && effectiveActiveIndex >= 0 && candidates[effectiveActiveIndex]) {
        e.preventDefault();
        applyCandidate(candidates[effectiveActiveIndex]);
        return;
      }
      if (promoteDraftTokens(draftText, true)) {
        e.preventDefault();
        setOpen(false);
        return;
      }
    }

    if (!showPopper || candidates.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setManualActiveIndex(
        effectiveActiveIndex < candidates.length - 1
          ? effectiveActiveIndex + 1
          : 0,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setManualActiveIndex(
        effectiveActiveIndex > 0
          ? effectiveActiveIndex - 1
          : candidates.length - 1,
      );
    } else if (e.key === "Tab") {
      const targetIdx = effectiveActiveIndex >= 0 ? effectiveActiveIndex : 0;
      e.preventDefault();
      applyCandidate(candidates[targetIdx]);
    }
  };

  const syncCursor = (el: HTMLInputElement | null) => {
    if (!el) return;
    setCursorPos(el.selectionStart ?? el.value.length);
  };

  const isLight = theme.palette.mode === "light";
  const lifted = focused || showPopper;
  const hasAnyContent = isRegexp
    ? keys.length > 0
    : committedTokens.length > 0 || draftText.length > 0;

  return (
    <ClickAwayListener
      onClickAway={() => {
        if (!isRegexp && draftText.trim()) {
          promoteDraftTokens(draftText, true);
        }
        setFocused(false);
        setOpen(false);
        setManualActiveIndex(null);
      }}
    >
      <Box
        ref={setContainerEl}
        sx={{ position: "relative", width: "100%", maxWidth: 672 }}
      >
        {/* Material Design 2 Search Bar: flat & bordered at rest, elevates on focus */}
        <Paper
          elevation={lifted ? 4 : 0}
          onClick={() => {
            inputRef.current?.focus();
          }}
          sx={{
            display: "flex",
            alignItems: "center",
            minHeight: 44,
            px: 1.5,
            py: 0.5,
            gap: 1,
            cursor: "text",
            borderRadius: showPopper ? "8px 8px 0 0" : "8px",
            border: "1px solid",
            borderColor: lifted
              ? isLight
                ? "transparent"
                : "rgba(255, 255, 255, 0.12)"
              : isLight
                ? "rgba(0, 0, 0, 0.16)"
                : "rgba(255, 255, 255, 0.16)",
            borderBottomColor: showPopper
              ? "transparent"
              : lifted
                ? isLight
                  ? "transparent"
                  : "rgba(255, 255, 255, 0.12)"
                : isLight
                  ? "rgba(0, 0, 0, 0.16)"
                  : "rgba(255, 255, 255, 0.16)",
            bgcolor: lifted
              ? "background.paper"
              : isLight
                ? "#ffffff"
                : "rgba(255, 255, 255, 0.06)",
            // Clip bottom shadow when suggestion sheet is attached so no shadow bleeds into the seam
            clipPath: showPopper ? "inset(-24px -24px 0px -24px)" : undefined,
            transition: theme.transitions.create(
              ["box-shadow", "background-color", "border-color", "border-radius"],
              { duration: theme.transitions.duration.short },
            ),
            "&:hover": lifted
              ? undefined
              : {
                  borderColor: isLight
                    ? "rgba(0, 0, 0, 0.36)"
                    : "rgba(255, 255, 255, 0.32)",
                },
          }}
        >
          <SearchIcon
            sx={{
              fontSize: 20,
              color: lifted ? "primary.main" : "action.active",
              transition: theme.transitions.create("color", {
                duration: theme.transitions.duration.shortest,
              }),
              flexShrink: 0,
            }}
          />

          {/* Tokenized badges + inline text input */}
          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 0.5,
              flex: 1,
              minWidth: 0,
            }}
          >
            {!isRegexp &&
              committedTokens.map((token, idx) => {
                const validation = validateFilterToken(
                  token.kind,
                  token.value,
                  searchIndexSets,
                  isDataLoaded,
                );
                const tooltipTitle = validation.valid
                  ? `${validation.rawTooltip}（点击编辑）`
                  : `${validation.errorMessage}（点击修改）`;

                return (
                  <Tooltip key={`${token.kind}:${token.value}`} title={tooltipTitle}>
                    <Chip
                      size="small"
                      icon={
                        validation.valid ? (
                          <PrefixIcon
                            kind={token.kind}
                            size={15}
                            color={
                              isLight
                                ? theme.palette.primary.dark
                                : theme.palette.primary.light
                            }
                          />
                        ) : (
                          <ErrorOutlineIcon sx={{ fontSize: 15 }} />
                        )
                      }
                      label={validation.displayLabel}
                      color={validation.valid ? "default" : "error"}
                      variant={validation.valid ? "filled" : "outlined"}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEditChip(idx);
                      }}
                      onDelete={(e) => {
                        e.stopPropagation();
                        handleRemoveChip(idx);
                      }}
                      sx={{
                        height: 26,
                        borderRadius: "6px",
                        fontSize: "0.8rem",
                        maxWidth: "100%",
                        "& .MuiChip-icon": {
                          ml: "7px",
                          mr: "-2px",
                        },
                        "& .MuiChip-label": {
                          px: "7px",
                        },
                        "& .MuiChip-deleteIcon": {
                          mr: "4px",
                          ml: "-2px",
                        },
                        ...(validation.valid
                          ? {
                              bgcolor: isLight
                                ? "rgba(25, 118, 210, 0.1)"
                                : "rgba(66, 165, 245, 0.18)",
                              color: isLight
                                ? theme.palette.primary.dark
                                : theme.palette.primary.light,
                              "& .MuiChip-deleteIcon": {
                                mr: "4px",
                                ml: "-2px",
                                color: isLight
                                  ? "rgba(21, 101, 192, 0.55)"
                                  : "rgba(144, 202, 249, 0.65)",
                                "&:hover": {
                                  color: isLight
                                    ? theme.palette.primary.dark
                                    : theme.palette.primary.light,
                                },
                              },
                            }
                          : {
                              bgcolor: isLight
                                ? "rgba(211, 47, 47, 0.06)"
                                : "rgba(244, 67, 54, 0.12)",
                            }),
                      }}
                    />
                  </Tooltip>
                );
              })}

            <InputBase
              inputRef={inputRef}
              value={isRegexp ? keys : draftText}
              placeholder={
                isRegexp
                  ? "输入正则表达式"
                  : committedTokens.length > 0
                    ? "继续输入关键词或前缀..."
                    : "搜索课程，支持 cat: / sem: / teacher:"
              }
              inputProps={{ "aria-label": "搜索课程" }}
              sx={{
                flex: "1 1 120px",
                minWidth: 96,
                fontSize: "0.95rem",
                lineHeight: 1.4,
                py: 0.25,
              }}
              onFocus={(e) => {
                setFocused(true);
                setOpen(true);
                syncCursor(e.target as HTMLInputElement);
              }}
              onClick={(e) => {
                e.stopPropagation();
                setFocused(true);
                setOpen(true);
                syncCursor(e.target as HTMLInputElement);
              }}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                if (!isRegexp) {
                  const val = (e.target as HTMLInputElement).value;
                  handleDraftChange(val, (e.target as HTMLInputElement).selectionStart);
                }
              }}
              onKeyUp={(e) => {
                if (
                  e.key !== "ArrowDown" &&
                  e.key !== "ArrowUp" &&
                  e.key !== "Enter" &&
                  e.key !== "Escape"
                ) {
                  syncCursor(e.target as HTMLInputElement);
                }
              }}
              onKeyDown={handleKeyDown}
              onChange={(e) =>
                handleDraftChange(e.target.value, e.target.selectionStart)
              }
            />
          </Box>

          {hasAnyContent && (
            <Tooltip title="清空">
              <IconButton
                size="small"
                onClick={(e) => {
                  e.stopPropagation();
                  setCommittedTokens([]);
                  setDraftText("");
                  setCursorPos(0);
                  setManualActiveIndex(null);
                  searchDispatch({ type: "SET_KEYS", payload: "" });
                  inputRef.current?.focus();
                }}
                aria-label="清空搜索"
              >
                <ClearIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}

          <Divider orientation="vertical" flexItem sx={{ my: 0.75 }} />

          <Tooltip title={isRegexp ? "正则搜索已开启" : "开启正则搜索"}>
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                if (isRegexp) {
                  // Switching back from regex mode: re-parse committed chips
                  const { extracted, remainingDraft } = extractPrefixTokens(
                    keys,
                    true,
                  );
                  setCommittedTokens(extracted);
                  setDraftText(remainingDraft);
                  setCursorPos(remainingDraft.length);
                } else {
                  // Switching to regex mode: promote nothing, keep full raw string
                  const full = serializeSearchTokens(committedTokens, draftText);
                  searchDispatch({ type: "SET_KEYS", payload: full });
                }
                searchDispatch({ type: "TOGGLE_REGEXP" });
                setManualActiveIndex(null);
              }}
              color={isRegexp ? "primary" : "default"}
              aria-label={isRegexp ? "关闭正则搜索" : "开启正则搜索"}
            >
              <RegexIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Paper>

        {/* Seamless MD2 Elevated Suggestion Sheet */}
        <Popper
          open={showPopper}
          anchorEl={containerEl}
          placement="bottom-start"
          style={{
            width: containerWidth > 0 ? containerWidth : undefined,
            zIndex: 1300,
          }}
        >
          <Paper
            elevation={4}
            sx={{
              borderRadius: "0 0 8px 8px",
              overflow: "hidden",
              bgcolor: "background.paper",
              border: "1px solid",
              borderTop: "none",
              borderColor: isLight
                ? "transparent"
                : "rgba(255, 255, 255, 0.12)",
              // Clip top shadow so the sheet merges seamlessly with the lifted search bar
              clipPath: "inset(0px -24px -24px -24px)",
            }}
          >
            <Divider />

            <Box
              sx={{
                px: 2,
                pt: 1,
                pb: 0.5,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 1,
              }}
            >
              <Typography
                variant="caption"
                sx={{
                  color: "text.secondary",
                  fontWeight: 500,
                  letterSpacing: 0.3,
                }}
              >
                {headerText}
              </Typography>
              <Typography
                variant="caption"
                color="text.disabled"
                sx={{ display: { xs: "none", sm: "inline" } }}
              >
                ↑↓ 选择 · Tab / Enter 补全
              </Typography>
            </Box>

            {candidates.length === 0 ? (
              <Box
                sx={{
                  px: 2,
                  py: 1.5,
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                }}
              >
                <ErrorOutlineIcon
                  fontSize="small"
                  color={
                    livePrefixValidation && !livePrefixValidation.valid
                      ? "error"
                      : "disabled"
                  }
                />
                <Typography
                  variant="body2"
                  color={
                    livePrefixValidation && !livePrefixValidation.valid
                      ? "error.main"
                      : "text.secondary"
                  }
                >
                  {livePrefixValidation?.errorMessage ??
                    `未找到包含 “${activeToken.query}” 的匹配项`}
                </Typography>
              </Box>
            ) : (
              <List
                dense
                disablePadding
                sx={{ maxHeight: 300, overflowY: "auto", pb: 0.5 }}
              >
                {candidates.map((item, idx) => {
                  const selected = idx === effectiveActiveIndex;
                  return (
                    <ListItemButton
                      key={item.key}
                      selected={selected}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyCandidate(item);
                      }}
                      onMouseEnter={() => setManualActiveIndex(idx)}
                      sx={{
                        px: 2,
                        py: 0.85,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 1.5,
                      }}
                    >
                      {item.kind === "prefix" ? (
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: 1,
                            width: "100%",
                          }}
                        >
                          <Box
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 1.25,
                              minWidth: 0,
                            }}
                          >
                            <PrefixIcon kind={item.prefixKind} />
                            <Typography
                              variant="body2"
                              sx={{
                                fontFamily: "monospace",
                                fontWeight: 600,
                                color: "primary.main",
                              }}
                            >
                              {item.label}
                            </Typography>
                            <Typography
                              variant="body2"
                              color="text.secondary"
                              noWrap
                            >
                              {item.description}
                            </Typography>
                          </Box>

                          <Box
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 0.5,
                              flexWrap: "wrap",
                            }}
                          >
                            {item.examples.map((ex) => (
                              <Chip
                                key={ex.display}
                                label={ex.display}
                                size="small"
                                variant="outlined"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  commitBadgeFromActiveSpan(
                                    item.prefixKind,
                                    ex.raw,
                                    false,
                                  );
                                }}
                                sx={{
                                  height: 22,
                                  fontFamily: "monospace",
                                  fontSize: "0.72rem",
                                  cursor: "pointer",
                                }}
                              />
                            ))}
                          </Box>
                        </Box>
                      ) : (
                        <>
                          <Box
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 1.25,
                              minWidth: 0,
                            }}
                          >
                            <PrefixIcon
                              kind={item.prefixKind}
                              muted={item.muted}
                            />
                            <Typography
                              variant="body2"
                              noWrap
                              sx={{
                                fontWeight: item.secondaryLabel ? 500 : 400,
                                color: item.muted
                                  ? "text.secondary"
                                  : "text.primary",
                              }}
                            >
                              {item.displayLabel}
                            </Typography>
                            {item.secondaryLabel && (
                              <Typography
                                variant="caption"
                                sx={{
                                  fontFamily: "monospace",
                                  color: "text.disabled",
                                  flexShrink: 0,
                                }}
                              >
                                {item.secondaryLabel}
                              </Typography>
                            )}
                          </Box>
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ flexShrink: 0 }}
                          >
                            {item.count} 门
                          </Typography>
                        </>
                      )}
                    </ListItemButton>
                  );
                })}
              </List>
            )}

            {mode === "guide" && (
              <>
                <Divider />
                <Box
                  sx={{
                    px: 2,
                    py: 0.75,
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    flexWrap: "wrap",
                  }}
                >
                  <Typography variant="caption" color="text.secondary">
                    组合示例：
                  </Typography>
                  <Chip
                    label={`CS ${syntaxExamples.sem[0].display}`}
                    size="small"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      const nextTokens: CommittedSearchToken[] = [
                        { kind: "sem", value: syntaxExamples.sem[0].raw },
                      ];
                      commitState(nextTokens, "CS");
                      setCursorPos(2);
                      setOpen(false);
                      focusInputAt(2);
                    }}
                    sx={{
                      height: 22,
                      fontFamily: "monospace",
                      fontSize: "0.72rem",
                      cursor: "pointer",
                    }}
                  />
                  <Chip
                    label={`${syntaxExamples.cat[0].display} ${syntaxExamples.sem[0].display}`}
                    size="small"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      const nextTokens: CommittedSearchToken[] = [
                        { kind: "cat", value: syntaxExamples.cat[0].raw },
                        { kind: "sem", value: syntaxExamples.sem[0].raw },
                      ];
                      commitState(nextTokens, "");
                      setCursorPos(0);
                      setOpen(false);
                      focusInputAt(0);
                    }}
                    sx={{
                      height: 22,
                      fontFamily: "monospace",
                      fontSize: "0.72rem",
                      cursor: "pointer",
                    }}
                  />
                </Box>
              </>
            )}
          </Paper>
        </Popper>
      </Box>
    </ClickAwayListener>
  );
}
