"use client";

import { useMemo } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import CheckIcon from "@mui/icons-material/Check";

import { buildCategoryStats } from "@/utils";
import type { Course } from "@/types";

interface CategoryFilterProps {
  /** All courses (used for stable ordering when contextual counts tie). */
  allCourses: Course[];
  /** Courses after institute + search filters (for contextual counts). */
  contextualCourses: Course[];
  selected: string[];
  onToggle: (category: string) => void;
  onClear: () => void;
}

export default function CategoryFilter({
  allCourses,
  contextualCourses,
  selected,
  onToggle,
  onClear,
}: CategoryFilterProps) {
  const categoryItems = useMemo(() => {
    const totalStats = buildCategoryStats(allCourses);
    const contextCounts = new Map<string, number>();

    for (const stat of buildCategoryStats(contextualCourses)) {
      contextCounts.set(stat.name, stat.count);
    }

    const isFilteredContext = contextualCourses.length < allCourses.length;

    return totalStats
      .map((stat) => ({
        ...stat,
        contextCount: contextCounts.get(stat.name) ?? 0,
      }))
      .filter((item) => {
        if (selected.includes(item.name)) return true;
        if (isFilteredContext) return item.contextCount > 0;
        return item.count > 0;
      })
      .sort((a, b) => {
        if (a.isUncategorized !== b.isUncategorized) {
          return a.isUncategorized ? 1 : -1;
        }
        return (
          b.contextCount - a.contextCount ||
          b.count - a.count ||
          a.name.localeCompare(b.name, "zh-CN")
        );
      });
  }, [allCourses, contextualCourses, selected]);

  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          mb: 1,
          gap: 1,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <Typography variant="caption" color="text.secondary">
            {selected.length > 0
              ? `已选 ${selected.length} 项（多选为“或”）`
              : "未选即全部，点选筛选"}
          </Typography>
          <Tooltip title="原始参考类别来自教务课程库，不同专业培养方案中的必/选修归属可能不同">
            <InfoOutlinedIcon
              sx={{ fontSize: 15, color: "text.disabled", cursor: "help" }}
            />
          </Tooltip>
        </Box>
        {selected.length > 0 && (
          <Button size="small" onClick={onClear} sx={{ minWidth: 0, px: 1 }}>
            清空
          </Button>
        )}
      </Box>

      {categoryItems.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
          当前条件下暂无可选分类
        </Typography>
      ) : (
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            gap: 0.75,
            maxHeight: { xs: 260, md: "min(380px, calc(100vh - 430px))" },
            minHeight: 120,
            overflowY: "auto",
            pr: 0.5,
          }}
        >
          {categoryItems.map((item) => {
            const isSelected = selected.includes(item.name);
            return (
              <Chip
                key={item.name}
                size="small"
                icon={isSelected ? <CheckIcon fontSize="small" /> : undefined}
                label={`${item.name} (${item.contextCount})`}
                color={isSelected ? "primary" : "default"}
                variant={isSelected ? "filled" : "outlined"}
                onClick={() => onToggle(item.name)}
                sx={{
                  maxWidth: "100%",
                  opacity: item.contextCount === 0 && !isSelected ? 0.5 : 1,
                }}
              />
            );
          })}
        </Box>
      )}
    </Box>
  );
}
