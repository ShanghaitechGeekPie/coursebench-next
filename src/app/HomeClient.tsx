"use client";

import { useMemo, useEffect, useRef, useState } from "react";
import Container from "@mui/material/Container";
import Grid from "@mui/material/Grid";
import Typography from "@mui/material/Typography";
import Pagination from "@mui/material/Pagination";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import { useSearch } from "@/contexts/SearchContext";
import {
  useCourseFilter,
  useCourseFilterDispatch,
} from "@/contexts/CourseFilterContext";
import {
  CategoryFilter,
  CourseCard,
  InstituteFilter,
  SortBar,
} from "@/components/course";
import { EmptyState } from "@/components/layout";
import { averageScore } from "@/utils/parseScore";
import { getCourseCategoryLabel, matchesCourseSearch } from "@/utils";
import type { ApiResponse, Course, SortKey, SortOrder } from "@/types";
import { ENOUGH_DATA_THRESHOLD } from "@/constants/scores";
import {
  Card,
  CardActions,
  CardContent,
  Collapse,
  Divider,
  IconButton,
  IconButtonProps,
  styled,
} from "@mui/material";
import { instituteNames } from "@/constants";
import { ExpandMoreSharp } from "@mui/icons-material";

const ITEMS_PER_PAGE = 12;

type FilterTab = "institute" | "category";

interface ExpandMoreProps extends IconButtonProps {
  expand: boolean;
}
const ExpandMore = styled((props: ExpandMoreProps) => {
  const { expand, ...other } = props;
  return <IconButton {...other} />;
})(({ theme }) => ({
  marginLeft: "auto",
  transition: theme.transitions.create("transform", {
    duration: theme.transitions.duration.shortest,
  }),
  variants: [
    {
      props: ({ expand }) => !expand,
      style: {
        transform: "rotate(0deg)",
      },
    },
    {
      props: ({ expand }) => !!expand,
      style: {
        transform: "rotate(180deg)",
      },
    },
  ],
}));

function courseComparator(key: SortKey, order: SortOrder) {
  return (a: Course, b: Course) => {
    let va: number, vb: number;
    switch (key) {
      case "score":
        va = averageScore(a.score);
        vb = averageScore(b.score);
        break;
      case "count":
        va = a.comment_num;
        vb = b.comment_num;
        break;
      case "credit":
        va = a.credit;
        vb = b.credit;
        break;
      case "newest":
        va = Date.parse(a.created_at);
        vb = Date.parse(b.created_at);
        break;
      default:
        va = averageScore(a.score);
        vb = averageScore(b.score);
    }
    return order === "asc" ? va - vb : vb - va;
  };
}

interface HomeClientProps {
  initialCourses: Course[];
}

export default function HomeClient({ initialCourses }: HomeClientProps) {
  const { data } = useSWR<ApiResponse<Course[]>>("/v1/course/all", fetcher, {
    fallbackData: { error: false, data: initialCourses },
  });
  const { keys, isRegexp } = useSearch();
  const {
    page,
    selected,
    selectedCategories,
    sortKey,
    order,
    includeDataInsufficient,
  } = useCourseFilter();
  const dispatch = useCourseFilterDispatch();

  const [collapsed, setCollapsed] = useState<boolean>(true);
  const [filterTab, setFilterTab] = useState<FilterTab>("institute");

  const courses = useMemo(() => data?.data ?? [], [data]);

  const knownCategoriesLower = useMemo(() => {
    const set = new Set<string>();
    for (const c of courses) {
      const cat = c.category?.trim();
      if (cat) set.add(cat.toLowerCase());
    }
    return set;
  }, [courses]);

  // Reset page to 1 when search input changes (skip initial mount)
  const prevSearchRef = useRef({ keys, isRegexp });
  useEffect(() => {
    const prev = prevSearchRef.current;
    if (prev.keys !== keys || prev.isRegexp !== isRegexp) {
      dispatch({ type: "SET_PAGE", payload: 1 });
      prevSearchRef.current = { keys, isRegexp };
    }
  }, [keys, isRegexp, dispatch]);

  // Stage 1: Institute + search filter (also used for contextual category counts)
  const coursesAfterInstituteAndSearch = useMemo(() => {
    let result = courses.filter((c) =>
      selected.includes(
        instituteNames.includes(c.institute) ? c.institute : "其他学院",
      ),
    );

    if (keys.trim()) {
      result = result.filter((c) =>
        matchesCourseSearch(c, keys, isRegexp, knownCategoriesLower),
      );
    }

    return result;
  }, [courses, selected, keys, isRegexp, knownCategoriesLower]);

  // Stage 2: Category filter + sort
  const filteredCourses = useMemo(() => {
    let result = [...coursesAfterInstituteAndSearch];

    if (selectedCategories.length > 0) {
      result = result.filter((c) =>
        selectedCategories.includes(getCourseCategoryLabel(c.category)),
      );
    }

    // Sort
    result.sort(courseComparator(sortKey, order));

    // Data insufficiency filter. Newly added courses have no comments yet, so
    // deferring them would defeat the "newest first" view.
    if (!includeDataInsufficient && sortKey !== "newest") {
      result.sort((a, b) => {
        const aInsufficient = a.comment_num < ENOUGH_DATA_THRESHOLD;
        const bInsufficient = b.comment_num < ENOUGH_DATA_THRESHOLD;
        if (aInsufficient && !bInsufficient) return 1;
        if (!aInsufficient && bInsufficient) return -1;
        return 0;
      });
    }

    return result;
  }, [
    coursesAfterInstituteAndSearch,
    selectedCategories,
    sortKey,
    order,
    includeDataInsufficient,
  ]);

  const isInstituteFiltered = selected.length < instituteNames.length;
  const isCategoryFiltered = selectedCategories.length > 0;
  const hasActiveSidebarFilters = isInstituteFiltered || isCategoryFiltered;

  const totalPages = Math.ceil(filteredCourses.length / ITEMS_PER_PAGE);
  const pagedCourses = filteredCourses.slice(
    (page - 1) * ITEMS_PER_PAGE,
    page * ITEMS_PER_PAGE,
  );

  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      <Grid container spacing={3}>
        {/* Sidebar */}
        <Grid size={{ xs: 12, md: 3 }}>
          <Card sx={{ position: "sticky", top: "130px" }}>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>
                排序和筛选
              </Typography>

              <SortBar
                sortKey={sortKey}
                order={order}
                onSortKeyChange={(k) =>
                  dispatch({ type: "SET_SORT_KEY", payload: k })
                }
                onOrderChange={(o) =>
                  dispatch({ type: "SET_ORDER", payload: o })
                }
                includeDataInsufficient={includeDataInsufficient}
                onIncludeDataInsufficientChange={(v) =>
                  dispatch({
                    type: "SET_INCLUDE_DATA_INSUFFICIENT",
                    payload: v,
                  })
                }
              />
            </CardContent>

            <Divider variant="middle" />

            <Collapse in={collapsed} timeout="auto" unmountOnExit>
              <Box sx={{ borderBottom: 1, borderColor: "divider", px: 1 }}>
                <Tabs
                  value={filterTab}
                  onChange={(_, v: FilterTab) => setFilterTab(v)}
                  variant="fullWidth"
                  aria-label="筛选维度切换"
                  sx={{ minHeight: 40 }}
                >
                  <Tab
                    value="institute"
                    label={
                      isInstituteFiltered
                        ? `学院 (${selected.length}/${instituteNames.length})`
                        : "学院"
                    }
                    sx={{ minHeight: 40, py: 0.75, fontSize: "0.85rem" }}
                  />
                  <Tab
                    value="category"
                    label={
                      isCategoryFiltered
                        ? `分类 (${selectedCategories.length})`
                        : "分类"
                    }
                    sx={{ minHeight: 40, py: 0.75, fontSize: "0.85rem" }}
                  />
                </Tabs>
              </Box>

              <CardContent sx={{ pt: 1.5 }}>
                {filterTab === "institute" ? (
                  <InstituteFilter
                    courses={courses}
                    selected={selected}
                    onSelectedChange={(s) =>
                      dispatch({ type: "SET_SELECTED", payload: s })
                    }
                  />
                ) : (
                  <CategoryFilter
                    allCourses={courses}
                    contextualCourses={coursesAfterInstituteAndSearch}
                    selected={selectedCategories}
                    onToggle={(cat) =>
                      dispatch({ type: "TOGGLE_CATEGORY", payload: cat })
                    }
                    onClear={() => dispatch({ type: "CLEAR_CATEGORIES" })}
                  />
                )}
              </CardContent>
            </Collapse>

            <CardActions sx={{ mx: 1 }}>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: "block", width: "100%" }}
              >
                共 {filteredCourses.length} 门课程
              </Typography>
              <ExpandMore
                expand={collapsed}
                onClick={() => setCollapsed((prev) => !prev)}
                aria-expanded={collapsed}
                aria-label="展开或收起筛选"
              >
                <ExpandMoreSharp />
              </ExpandMore>
            </CardActions>
          </Card>
        </Grid>

        {/* Main content */}
        <Grid size={{ xs: 12, md: 9 }}>
          {hasActiveSidebarFilters && (
            <Box
              sx={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 0.75,
                mb: 2,
              }}
            >
              {isInstituteFiltered && (
                <Chip
                  size="small"
                  label={`学院: 已选 ${selected.length}/${instituteNames.length}`}
                  onDelete={() =>
                    dispatch({ type: "SET_SELECTED", payload: instituteNames })
                  }
                />
              )}
              {selectedCategories.map((cat) => (
                <Chip
                  key={cat}
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={`分类: ${cat}`}
                  onDelete={() =>
                    dispatch({ type: "TOGGLE_CATEGORY", payload: cat })
                  }
                />
              ))}
              <Button
                size="small"
                onClick={() => {
                  dispatch({ type: "SET_SELECTED", payload: instituteNames });
                  dispatch({ type: "CLEAR_CATEGORIES" });
                }}
                sx={{ ml: 0.5 }}
              >
                重置筛选
              </Button>
            </Box>
          )}

          {pagedCourses.length === 0 ? (
            <EmptyState message="没有找到匹配的课程" />
          ) : (
            <>
              <Grid container spacing={2}>
                {pagedCourses.map((course) => (
                  <Grid key={course.id} size={{ xs: 12, sm: 6 }}>
                    <CourseCard course={course} />
                  </Grid>
                ))}
              </Grid>

              {totalPages > 1 && (
                <Box sx={{ display: "flex", justifyContent: "center", mt: 3 }}>
                  <Pagination
                    count={totalPages}
                    page={page}
                    onChange={(_, p) =>
                      dispatch({ type: "SET_PAGE", payload: p })
                    }
                    color="primary"
                    shape="rounded"
                  />
                </Box>
              )}
            </>
          )}
        </Grid>
      </Grid>
    </Container>
  );
}
