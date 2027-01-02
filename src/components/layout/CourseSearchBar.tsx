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

import { fetcher } from "@/lib/fetcher";
import { useSearch, useSearchDispatch } from "@/contexts/SearchContext";
import {
  buildCategoryStats,
  buildSemesterStats,
  buildTeacherStats,
  formatPrefixedToken,
  getActiveSearchToken,
  replaceSearchToken,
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
      examples: string[];
      insertText: string;
      appendSpace: boolean;
    }
  | {
      kind: "value";
      key: string;
      prefixKind: SearchPrefixKind;
      name: string;
      count: number;
      muted?: boolean;
      insertText: string;
      appendSpace: boolean;
    };

const MAX_TEACHER_CANDIDATES = 30;

function PrefixIcon({
  kind,
  muted,
}: {
  kind: SearchPrefixKind;
  muted?: boolean;
}) {
  const sx = {
    fontSize: 18,
    color: muted ? "text.disabled" : "action.active",
    flexShrink: 0,
  };
  if (kind === "sem") return <CalendarMonthOutlinedIcon sx={sx} />;
  if (kind === "teacher") return <PersonOutlinedIcon sx={sx} />;
  return <LocalOfferOutlinedIcon sx={sx} />;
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
  const categoryStats = useMemo(() => buildCategoryStats(courses), [courses]);
  const semesterStats = useMemo(() => buildSemesterStats(courses), [courses]);
  const teacherStats = useMemo(() => buildTeacherStats(courses), [courses]);

  const syntaxExamples = useMemo(() => {
    const catExamples = categoryStats
      .filter((s) => !s.isUncategorized)
      .slice(0, 2)
      .map((s) => formatPrefixedToken("cat", s.name));
    const semExamples = semesterStats
      .slice(0, 2)
      .map((s) => formatPrefixedToken("sem", s.name));
    const teacherExamples = teacherStats
      .slice(0, 2)
      .map((s) => formatPrefixedToken("teacher", s.name));

    return {
      cat: catExamples.length > 0 ? catExamples : ["cat:专业选修", "cat:专业必修"],
      sem:
        semExamples.length > 0
          ? semExamples
          : ["sem:2026-2027-1", "sem:2025-2026-2"],
      teacher:
        teacherExamples.length > 0
          ? teacherExamples
          : ["teacher:杨华", "teacher:廖树林"],
    };
  }, [categoryStats, semesterStats, teacherStats]);

  const activeToken = useMemo(
    () => getActiveSearchToken(keys, cursorPos),
    [keys, cursorPos],
  );

  const { mode, headerText, candidates } = useMemo((): {
    mode: "none" | "prefix-value" | "guide" | "suggest";
    headerText: string;
    candidates: SearchCandidate[];
  } => {
    if (isRegexp) {
      return {
        mode: "none" as const,
        headerText: "",
        candidates: [] as SearchCandidate[],
      };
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
        mode: "prefix-value" as const,
        headerText: q ? `分类匹配 (${matched.length})` : `按分类筛选 (${matched.length})`,
        candidates: matched.map((s) => ({
          kind: "value" as const,
          key: `cat:${s.name}`,
          prefixKind: "cat" as const,
          name: s.name,
          count: s.count,
          muted: s.isUncategorized,
          insertText: formatPrefixedToken("cat", s.name),
          appendSpace: true,
        })),
      };
    }

    if (activeToken.prefixKind === "sem") {
      const matched = semesterStats.filter(
        (s) => !q || s.name.toLowerCase().includes(q),
      );

      return {
        mode: "prefix-value" as const,
        headerText: q
          ? `学期匹配 (${matched.length})`
          : `按开课学期筛选 (${matched.length})`,
        candidates: matched.map((s) => ({
          kind: "value" as const,
          key: `sem:${s.name}`,
          prefixKind: "sem" as const,
          name: s.name,
          count: s.count,
          insertText: formatPrefixedToken("sem", s.name),
          appendSpace: true,
        })),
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
        mode: "prefix-value" as const,
        headerText:
          matched.length > MAX_TEACHER_CANDIDATES
            ? `按授课老师筛选（显示前 ${MAX_TEACHER_CANDIDATES} / 共 ${matched.length} 位）`
            : `按授课老师筛选 (${matched.length})`,
        candidates: limited.map((s) => ({
          kind: "value" as const,
          key: `teacher:${s.name}`,
          prefixKind: "teacher" as const,
          name: s.name,
          count: s.count,
          insertText: formatPrefixedToken("teacher", s.name),
          appendSpace: true,
        })),
      };
    }

    // Case 2: empty active token — show syntax guide with clickable examples
    if (!q) {
      const prefixGuide: SearchCandidate[] = [
        {
          kind: "prefix",
          key: "guide:cat",
          prefixKind: "cat",
          label: "cat:",
          description: "按分类",
          examples: syntaxExamples.cat,
          insertText: "cat:",
          appendSpace: false,
        },
        {
          kind: "prefix",
          key: "guide:sem",
          prefixKind: "sem",
          label: "sem:",
          description: "按开课学期",
          examples: syntaxExamples.sem,
          insertText: "sem:",
          appendSpace: false,
        },
        {
          kind: "prefix",
          key: "guide:teacher",
          prefixKind: "teacher",
          label: "teacher:",
          description: "按授课老师（可简写 tea:）",
          examples: syntaxExamples.teacher,
          insertText: "teacher:",
          appendSpace: false,
        },
      ];

      return {
        mode: "guide" as const,
        headerText: "筛选语法",
        candidates: prefixGuide,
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
        appendSpace: false,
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
        appendSpace: false,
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
        appendSpace: false,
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
        name: s.name,
        count: s.count,
        muted: s.isUncategorized,
        insertText: formatPrefixedToken("cat", s.name),
        appendSpace: true,
      });
    }

    const matchedSems = semesterStats
      .filter((s) => s.name.toLowerCase().includes(q))
      .slice(0, 3);

    for (const s of matchedSems) {
      items.push({
        kind: "value",
        key: `sem:${s.name}`,
        prefixKind: "sem",
        name: s.name,
        count: s.count,
        insertText: formatPrefixedToken("sem", s.name),
        appendSpace: true,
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
        name: s.name,
        count: s.count,
        insertText: formatPrefixedToken("teacher", s.name),
        appendSpace: true,
      });
    }

    return {
      mode: "suggest" as const,
      headerText: "快速筛选建议",
      candidates: items,
    };
  }, [
    isRegexp,
    activeToken,
    categoryStats,
    semesterStats,
    teacherStats,
    syntaxExamples,
  ]);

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

  const insertTokenText = (
    insertText: string,
    appendSpace: boolean,
    keepOpen: boolean,
  ) => {
    const { nextValue, nextCursor } = replaceSearchToken(
      keys,
      activeToken.start,
      activeToken.end,
      insertText,
      appendSpace,
    );

    searchDispatch({ type: "SET_KEYS", payload: nextValue });
    setCursorPos(nextCursor);
    setManualActiveIndex(null);
    setOpen(keepOpen);

    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const applyCandidate = (item: SearchCandidate) => {
    insertTokenText(item.insertText, item.appendSpace, item.kind === "prefix");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showPopper) return;

    if (e.key === "Escape") {
      setOpen(false);
      setManualActiveIndex(null);
      return;
    }

    if (candidates.length === 0) return;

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
    } else if (e.key === "Enter" && effectiveActiveIndex >= 0) {
      e.preventDefault();
      applyCandidate(candidates[effectiveActiveIndex]);
    }
  };

  const syncCursor = (el: HTMLInputElement | null) => {
    if (!el) return;
    setCursorPos(el.selectionStart ?? el.value.length);
  };

  const isLight = theme.palette.mode === "light";
  const lifted = focused || showPopper;

  return (
    <ClickAwayListener
      onClickAway={() => {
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
          sx={{
            display: "flex",
            alignItems: "center",
            height: 44,
            px: 1.5,
            gap: 1,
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

          <InputBase
            inputRef={inputRef}
            fullWidth
            value={keys}
            placeholder={
              isRegexp
                ? "输入正则表达式"
                : "搜索课程，支持 cat: / sem: / teacher:"
            }
            inputProps={{ "aria-label": "搜索课程" }}
            sx={{
              fontSize: "0.95rem",
              lineHeight: 1.4,
            }}
            onFocus={(e) => {
              setFocused(true);
              setOpen(true);
              syncCursor(e.target as HTMLInputElement);
            }}
            onClick={(e) => {
              setFocused(true);
              setOpen(true);
              syncCursor(e.target as HTMLInputElement);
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
            onChange={(e) => {
              const val = e.target.value;
              searchDispatch({ type: "SET_KEYS", payload: val });
              setCursorPos(e.target.selectionStart ?? val.length);
              setManualActiveIndex(null);
              setOpen(true);
            }}
          />

          {keys.length > 0 && (
            <Tooltip title="清空">
              <IconButton
                size="small"
                onClick={() => {
                  searchDispatch({ type: "SET_KEYS", payload: "" });
                  setCursorPos(0);
                  setManualActiveIndex(null);
                  inputRef.current?.focus();
                }}
                aria-label="清空搜索"
              >
                <ClearIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}

          <Divider orientation="vertical" flexItem sx={{ my: 1 }} />

          <Tooltip title={isRegexp ? "正则搜索已开启" : "开启正则搜索"}>
            <IconButton
              size="small"
              onClick={() => {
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
              <Box sx={{ px: 2, py: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  未找到包含 “{activeToken.query}” 的匹配项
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
                                key={ex}
                                label={ex}
                                size="small"
                                variant="outlined"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  insertTokenText(ex, true, false);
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
                              sx={{
                                fontFamily: "monospace",
                                color: "primary.main",
                                flexShrink: 0,
                              }}
                            >
                              {item.prefixKind}:
                            </Typography>
                            <Typography
                              variant="body2"
                              noWrap
                              sx={{
                                color: item.muted
                                  ? "text.secondary"
                                  : "text.primary",
                              }}
                            >
                              {item.name}
                            </Typography>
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
                  {[
                    `CS ${syntaxExamples.sem[0]}`,
                    `${syntaxExamples.cat[0]} ${syntaxExamples.sem[0]}`,
                  ].map((combo) => (
                    <Chip
                      key={combo}
                      label={combo}
                      size="small"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        searchDispatch({ type: "SET_KEYS", payload: `${combo} ` });
                        setCursorPos(combo.length + 1);
                        setOpen(false);
                        requestAnimationFrame(() => inputRef.current?.focus());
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
              </>
            )}
          </Paper>
        </Popper>
      </Box>
    </ClickAwayListener>
  );
}
