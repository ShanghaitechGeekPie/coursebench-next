"use client";

import { useState, useMemo, useEffect } from "react";
import Container from "@mui/material/Container";
import Grid from "@mui/material/Grid";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import useSWR from "swr";

import { fetcher } from "@/lib/fetcher";
import {
  CourseDetailCard,
  CourseEnrichmentSection,
  TeacherGroupFilter,
  CommentCard,
  CommentDialog,
  WriteCommentButton,
  useCommentDialog,
} from "@/components/course";
import { EmptyState } from "@/components/layout";
import { sortCmp } from "@/utils";
import type { ApiResponse, Comment, CommentSortKey, SortOrder, CourseDetail } from "@/types";
import {
  Card,
  CardContent,
  Divider,
  Slider,
  SpeedDial,
  SpeedDialAction,
  SpeedDialIcon,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import { ArrowUpward, Edit } from "@mui/icons-material";
import { nowYear, startYear } from "@/constants/forms";

const sortOptions: { label: string; value: CommentSortKey }[] = [
  { label: "发布时间", value: "post_time" },
  { label: "修改时间", value: "update_time" },
  { label: "赞同数", value: "like" },
];

interface CourseDetailClientProps {
  courseId: number;
  initialCourse: CourseDetail;
  initialComments: Comment[];
}

export default function CourseDetailClient({
  courseId,
  initialCourse,
  initialComments,
}: CourseDetailClientProps) {
  const { data: courseData, mutate: mutateCourse } = useSWR<ApiResponse<CourseDetail>>(
    `/v1/course/${courseId}`,
    fetcher,
    { fallbackData: { error: false, data: initialCourse } },
  );
  const { data: commentsData, mutate: mutateComments } = useSWR<ApiResponse<Comment[]>>(
    `/v1/comment/course/${courseId}`,
    fetcher,
    { fallbackData: { error: false, data: initialComments } },
  );

  const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);
  const [commentSort, setCommentSort] = useState<CommentSortKey>("post_time");
  const [order, setOrder] = useState<SortOrder>("desc");
  const [yearRange, setYearRange] = useState<number[]>([startYear, nowYear]);
  const [isInitialized, setIsInitialized] = useState(false);

  const course = courseData?.data;
  const comments = commentsData?.data ?? [];

  // Initialize selectedGroupIds with all groups (default all selected)
  if (course && !isInitialized) {
    setSelectedGroupIds(course.groups.map((g) => g.id));
    setIsInitialized(true);
  }

  // Scroll to comment anchored in URL hash after loading
  useEffect(() => {
    if (!isInitialized) return;
    const hash = window.location.hash;
    if (!hash) return;
    const timer = setTimeout(() => {
      const el = document.getElementById(hash.slice(1));
      if (el) {
        const elementPosition = el.getBoundingClientRect().top + window.pageYOffset;
        const offsetPosition = elementPosition - 100;
        window.scrollTo({
          top: offsetPosition,
          behavior: "smooth",
        });
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [isInitialized]);

  // Handler to refresh both course and comments data
  const handleDataRefresh = () => {
    mutateComments();
    mutateCourse();
  };

  const commentDialog = useCommentDialog({
    comments,
    onSuccess: handleDataRefresh,
  });

  // Filter + sort comments
  const displayedComments = useMemo(() => {
    let result = [...comments];
    const totalGroups = course?.groups.length ?? 0;

    if (selectedGroupIds.length === 0) {
      return [];
    }

    if (selectedGroupIds.length < totalGroups) {
      result = result.filter((c) =>
        selectedGroupIds.includes(c.group?.id ?? 0),
      );
    }

    result.sort(sortCmp<Comment>(commentSort, order));

    return result.filter((i) => {
      const year = Math.floor(i.semester / 100);
      return (
        year >= (yearRange.at(0) || startYear) &&
        year <= (yearRange.at(1) || nowYear)
      );
    });
  }, [comments, selectedGroupIds, commentSort, course?.groups.length, order, yearRange]);

  if (!course) {
    return (
      <Container maxWidth="lg" sx={{ py: 3 }}>
        <EmptyState message="课程不存在" />
      </Container>
    );
  }

  return (
    <Container maxWidth="lg" sx={{ py: 3 }}>
      <CommentDialog
        courseId={course.id}
        groups={course.groups}
        {...commentDialog}
      />

      <SpeedDial
        ariaLabel="More Actions"
        sx={{
          position: "fixed",
          bottom: { xs: 16, md: 32 },
          right: { xs: 16, md: 32 },
          "& .MuiSpeedDialIcon-icon": {
            mb: "4px !important",
          },
        }}
        icon={<SpeedDialIcon />}
      >
        <SpeedDialAction
          key="comment"
          icon={<Edit />}
          slotProps={{
            tooltip: {
              open: true,
              title: commentDialog.hasComments ? "我的评价" : "写评价",
            },
          }}
          onClick={commentDialog.handleOpen}
        />
        <SpeedDialAction
          key="edit"
          icon={<ArrowUpward />}
          slotProps={{
            tooltip: {
              open: true,
              title: "返回顶部",
            },
          }}
          onClick={() => {
            window?.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      </SpeedDial>
      <Grid container spacing={3}>
        <CourseDetailCard course={course} comments={displayedComments} />
        <CourseEnrichmentSection
          course={course}
          onSelectGroup={(groupId) => setSelectedGroupIds([groupId])}
        />

        {/* Sidebar: filters */}
        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ position: "sticky", top: "100px" }}>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>
                排序和筛选
              </Typography>

              <Box sx={{ display: "flex", gap: 1 }}>
                <FormControl size="small" sx={{ minWidth: 120 }}>
                  <InputLabel>排序方式</InputLabel>
                  <Select
                    value={commentSort}
                    label="排序方式"
                    onChange={(e) =>
                      setCommentSort(e.target.value as CommentSortKey)
                    }
                  >
                    {sortOptions.map((opt) => (
                      <MenuItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                <ToggleButtonGroup
                  value={order}
                  exclusive
                  onChange={(_, v) => v && setOrder(v)}
                  size="small"
                >
                  <ToggleButton value="desc">降序</ToggleButton>
                  <ToggleButton value="asc">升序</ToggleButton>
                </ToggleButtonGroup>
              </Box>

              <Divider variant="fullWidth" sx={{ my: 2 }} />

              <Box
                sx={{ display: "flex", gap: 2, alignItems: "center", mb: 2 }}
              >
                <Typography variant="caption" color="textSecondary">
                  {startYear}
                </Typography>
                <Slider
                  value={yearRange}
                  onChange={(_, v) => setYearRange(v)}
                  valueLabelDisplay="auto"
                  min={startYear}
                  max={nowYear}
                />
                <Typography variant="caption" color="textSecondary">
                  {nowYear}
                </Typography>
              </Box>

              <TeacherGroupFilter
                groups={course.groups}
                selectedGroupIds={selectedGroupIds}
                onSelectedChange={setSelectedGroupIds}
              />
            </CardContent>
          </Card>
        </Grid>

        {/* Main: detail + comments */}
        <Grid size={{ xs: 12, md: 8 }}>
          <Box sx={{ mt: 3 }}>
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                mb: 2,
              }}
            >
              <WriteCommentButton
                courseId={course.id}
                groups={course.groups}
                comments={comments}
                onSuccess={handleDataRefresh}
              />
            </Box>

            {displayedComments.length === 0 ? (
              <EmptyState message="暂无评价，来写第一条吧！" />
            ) : (
              displayedComments.map((comment) => (
                <CommentCard key={comment.id} comment={comment} />
              ))
            )}
          </Box>
        </Grid>
      </Grid>
    </Container>
  );
}
