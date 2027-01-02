"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import useSWR from "swr";
import Box from "@mui/material/Box";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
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
import SearchIcon from "@mui/icons-material/Search";
import ClearIcon from "@mui/icons-material/Clear";
import RegexIcon from "@mui/icons-material/DataObject";
import LocalOfferOutlinedIcon from "@mui/icons-material/LocalOfferOutlined";
import TipsAndUpdatesOutlinedIcon from "@mui/icons-material/TipsAndUpdatesOutlined";

import { fetcher } from "@/lib/fetcher";
import { useSearch, useSearchDispatch } from "@/contexts/SearchContext";
import {
  buildCategoryStats,
  formatCategoryToken,
  getActiveSearchToken,
  replaceSearchToken,
} from "@/utils";
import type { ApiResponse, Course } from "@/types";

interface CourseSearchBarProps {
  enabled: boolean;
}

type SearchCandidate =
  | {
      kind: "prefix";
      key: string;
      label: string;
      description: string;
      insertText: string;
      appendSpace: boolean;
    }
  | {
      kind: "category";
      key: string;
      name: string;
      count: number;
      isUncategorized: boolean;
      insertText: string;
      appendSpace: boolean;
    };

export default function CourseSearchBar({ enabled }: CourseSearchBarProps) {
  const { keys, isRegexp } = useSearch();
  const searchDispatch = useSearchDispatch();

  const { data } = useSWR<ApiResponse<Course[]>>(
    enabled ? "/v1/course/all" : null,
    fetcher,
  );

  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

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

  const categoryStats = useMemo(
    () => buildCategoryStats(data?.data ?? []),
    [data],
  );

  const activeToken = useMemo(
    () => getActiveSearchToken(keys, cursorPos),
    [keys, cursorPos],
  );

  const { headerText, candidates } = useMemo(() => {
    if (isRegexp || categoryStats.length === 0) {
      return { headerText: "", candidates: [] as SearchCandidate[] };
    }

    const q = activeToken.query.trim().toLowerCase();

    // Case 1: explicit `cat:` / `类:` prefix — list all matching raw categories
    if (activeToken.isCategoryPrefix) {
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

      const items: SearchCandidate[] = matched.map((s) => ({
        kind: "category",
        key: `cat:${s.name}`,
        name: s.name,
        count: s.count,
        isUncategorized: s.isUncategorized,
        insertText: formatCategoryToken(s.name),
        appendSpace: true,
      }));

      return {
        headerText: q
          ? `参考类别匹配 (${matched.length})`
          : `选择参考类别 (共 ${matched.length} 类，支持多个 cat: 为“或”关系)`,
        candidates: items,
      };
    }

    // Case 2: empty active token (empty input or right after a space)
    if (!q) {
      const topCategories = categoryStats
        .filter((s) => !s.isUncategorized)
        .slice(0, 8);

      const items: SearchCandidate[] = [
        {
          kind: "prefix",
          key: "prefix:cat:",
          label: "cat:",
          description: "按原始参考类别精准筛选（如 cat:专业选修）",
          insertText: "cat:",
          appendSpace: false,
        },
        ...topCategories.map((s) => ({
          kind: "category" as const,
          key: `cat:${s.name}`,
          name: s.name,
          count: s.count,
          isUncategorized: s.isUncategorized,
          insertText: formatCategoryToken(s.name),
          appendSpace: true,
        })),
      ];

      return {
        headerText: "搜索语法与高频参考类别",
        candidates: items,
      };
    }

    // Case 3: normal keyword — suggest `cat:` prefix or matching raw categories
    const items: SearchCandidate[] = [];

    if ("cat:".startsWith(q) || "category:".startsWith(q)) {
      items.push({
        kind: "prefix",
        key: "prefix:cat:",
        label: "cat:",
        description: "按原始参考类别精准筛选（多个 cat: 为“或”关系）",
        insertText: "cat:",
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
      .slice(0, 8);

    for (const s of matchedCats) {
      items.push({
        kind: "category",
        key: `cat:${s.name}`,
        name: s.name,
        count: s.count,
        isUncategorized: s.isUncategorized,
        insertText: formatCategoryToken(s.name),
        appendSpace: true,
      });
    }

    return {
      headerText: "按参考类别精准筛选",
      candidates: items,
    };
  }, [isRegexp, categoryStats, activeToken]);

  const showPopper =
    enabled &&
    open &&
    !isRegexp &&
    Boolean(containerEl) &&
    (candidates.length > 0 || activeToken.isCategoryPrefix);

  const effectiveActiveIndex =
    manualActiveIndex !== null && manualActiveIndex < candidates.length
      ? manualActiveIndex
      : activeToken.isCategoryPrefix && candidates.length > 0
        ? 0
        : -1;

  const applyCandidate = (item: SearchCandidate) => {
    const { nextValue, nextCursor } = replaceSearchToken(
      keys,
      activeToken.start,
      activeToken.end,
      item.insertText,
      item.appendSpace,
    );

    searchDispatch({ type: "SET_KEYS", payload: nextValue });
    setCursorPos(nextCursor);
    setManualActiveIndex(null);

    if (item.kind === "prefix") {
      setOpen(true);
    } else {
      setOpen(false);
    }

    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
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

  return (
    <ClickAwayListener
      onClickAway={() => {
        setOpen(false);
        setManualActiveIndex(null);
      }}
    >
      <Box
        ref={setContainerEl}
        sx={{ position: "relative", width: "100%", maxWidth: 672 }}
      >
        <TextField
          inputRef={inputRef}
          fullWidth
          size="small"
          placeholder={
            isRegexp
              ? "输入正则表达式"
              : "搜索课程名 / 课号 / 类别，输入 cat: 按参考类别筛选"
          }
          value={keys}
          onFocus={(e) => {
            setOpen(true);
            syncCursor(e.target as HTMLInputElement);
          }}
          onClick={(e) => {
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
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
              endAdornment: (
                <InputAdornment position="end">
                  {keys.length > 0 && (
                    <Tooltip title="清空搜索">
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
                  <Tooltip
                    title={isRegexp ? "正则表达式已开启" : "开启正则搜索"}
                  >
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
                </InputAdornment>
              ),
            },
          }}
        />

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
            elevation={6}
            sx={{
              mt: 0.75,
              overflow: "hidden",
              border: 1,
              borderColor: "divider",
              borderRadius: 1.5,
            }}
          >
            <Box
              sx={{
                px: 1.5,
                py: 0.75,
                bgcolor: "action.hover",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 1,
              }}
            >
              <Typography variant="caption" color="text.secondary">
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
                  未找到包含 “{activeToken.query}” 的参考类别
                </Typography>
              </Box>
            ) : (
              <List
                dense
                disablePadding
                sx={{ maxHeight: 300, overflowY: "auto" }}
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
                        px: 1.5,
                        py: 0.75,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 1,
                      }}
                    >
                      {item.kind === "prefix" ? (
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            gap: 1,
                            minWidth: 0,
                          }}
                        >
                          <TipsAndUpdatesOutlinedIcon
                            fontSize="small"
                            color="primary"
                          />
                          <Chip
                            label={item.label}
                            size="small"
                            color="primary"
                            variant="outlined"
                            sx={{
                              height: 20,
                              fontFamily: "monospace",
                              fontSize: "0.75rem",
                            }}
                          />
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            noWrap
                          >
                            {item.description}
                          </Typography>
                        </Box>
                      ) : (
                        <>
                          <Box
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 1,
                              minWidth: 0,
                            }}
                          >
                            <LocalOfferOutlinedIcon
                              sx={{
                                fontSize: 16,
                                color: item.isUncategorized
                                  ? "text.disabled"
                                  : "text.secondary",
                                flexShrink: 0,
                              }}
                            />
                            <Typography
                              variant="caption"
                              sx={{
                                fontFamily: "monospace",
                                color: "primary.main",
                                flexShrink: 0,
                              }}
                            >
                              cat:
                            </Typography>
                            <Typography
                              variant="body2"
                              noWrap
                              sx={{
                                color: item.isUncategorized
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

            <Divider />
            <Box sx={{ px: 1.5, py: 0.5, bgcolor: "background.default" }}>
              <Typography variant="caption" color="text.disabled">
                参考类别来自教务课程库原始字段，具体归属以本专业培养方案为准
              </Typography>
            </Box>
          </Paper>
        </Popper>
      </Box>
    </ClickAwayListener>
  );
}
