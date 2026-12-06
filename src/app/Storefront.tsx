"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Grid from "@mui/material/Grid";
import IconButton from "@mui/material/IconButton";
import MobileStepper from "@mui/material/MobileStepper";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { alpha } from "@mui/material/styles";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import useSWR from "swr";

import type { ApiResponse, Comment } from "@/types";
import { fetcher } from "@/lib/fetcher";
import { getInstituteColor } from "@/constants";
import { averageScore } from "@/utils/parseScore";
import { getUserDisplayName } from "@/utils";
import { semesterToReadable, timeAgo } from "@/utils/formatTime";

interface StorefrontProps {
  comments: Comment[];
}

function excerpt(text: string, max = 88) {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > max
    ? `${normalized.slice(0, max)}…`
    : normalized;
}

function scoreTone(score: number) {
  if (score >= 4) return "#2e7d32";
  if (score >= 3) return "#ed6c02";
  return "#d32f2f";
}

function courseCreatedAt(comment: Comment) {
  return Date.parse(comment.course.created_at) || 0;
}

/** Spread of overall review scores for one course. */
function scoreDeviation(items: Comment[]) {
  const scores = items
    .map((item) => averageScore(item.score))
    .filter((score) => score > 0);
  if (scores.length < 2) return 0;
  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  const variance =
    scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) /
    scores.length;
  return Math.sqrt(variance);
}

function dedupeByCourse(items: Comment[]) {
  const seen = new Set<number>();
  return items.filter((item) => {
    if (!item.course?.id || seen.has(item.course.id)) return false;
    seen.add(item.course.id);
    return true;
  });
}

export default function Storefront({ comments }: StorefrontProps) {
  const [heroIndex, setHeroIndex] = useState(0);
  const heroRef = useRef<HTMLDivElement>(null);
  const programmaticTargetRef = useRef<number | null>(null);

  const pool = comments.filter((comment) => comment.course?.name);
  const byLikes = [...pool].sort(
    (a, b) => b.like - a.like || b.post_time - a.post_time,
  );
  const heroSlides = dedupeByCourse(byLikes).slice(0, 5);
  const currentCourseId =
    heroSlides[heroIndex]?.course.id ?? heroSlides[0]?.course.id ?? null;

  const { data: courseCommentsData, isLoading: isCourseCommentsLoading } =
    useSWR<ApiResponse<Comment[]>>(
      currentCourseId ? `/v1/comment/course/${currentCourseId}` : null,
      fetcher,
      { revalidateOnFocus: false },
    );

  if (heroSlides.length === 0) return null;

  const hero = heroSlides[0];
  const activeHero = heroSlides[heroIndex] ?? hero;

  const heroCourseIds = new Set(heroSlides.map((slide) => slide.course.id));
  const fallbackTiles = comments.filter(
    (item) =>
      item.course?.id === activeHero.course.id && item.id !== activeHero.id,
  );
  const sideTiles = [...(courseCommentsData?.data ?? fallbackTiles)]
    .filter((item) => item.id !== activeHero.id)
    .sort((a, b) => b.like - a.like || b.post_time - a.post_time)
    .slice(0, 6);
  const sideLoading =
    isCourseCommentsLoading && fallbackTiles.length === 0;

  // Group reviews by course so "褒贬不一" can look at score dispersion.
  const byCourse = new Map<number, Comment[]>();
  for (const comment of pool) {
    const items = byCourse.get(comment.course.id) ?? [];
    items.push(comment);
    byCourse.set(comment.course.id, items);
  }
  const polarizingPool = [...byCourse.values()]
    .map((items) => ({ items, deviation: scoreDeviation(items) }))
    .filter((entry) => entry.deviation > 0)
    .sort((a, b) => b.deviation - a.deviation)
    .map(
      (entry) =>
        [...entry.items].sort(
          (a, b) => averageScore(a.score) - averageScore(b.score),
        )[0],
    );

  // Rails share a pool; "褒贬不一" runs first because multi-review courses are rare.
  const usedCourseIds = new Set<number>();
  const takeCourses = (items: Comment[], count: number) => {
    const picked = dedupeByCourse(
      items.filter((item) => !usedCourseIds.has(item.course.id)),
    ).slice(0, count);
    picked.forEach((item) => usedCourseIds.add(item.course.id));
    return picked;
  };

  const polarizing = takeCourses(polarizingPool, 4);
  heroCourseIds.forEach((id) => usedCourseIds.add(id));

  const latest = takeCourses(
    [...pool].sort((a, b) => courseCreatedAt(b) - courseCreatedAt(a)),
    4,
  );
  const discussed = takeCourses(
    [...pool].sort(
      (a, b) =>
        b.like + b.dislike - (a.like + a.dislike) ||
        b.post_time - a.post_time,
    ),
    4,
  );
  const praisedPool = pool.filter((item) => averageScore(item.score) >= 4);
  const loved = takeCourses(
    [...(praisedPool.length > 0 ? praisedPool : pool)].sort(
      (a, b) => b.like - a.like || b.post_time - a.post_time,
    ),
    4,
  );

  const sections: {
    title: string;
    subtitle: string;
    items: Comment[];
    badge?: "polarized";
  }[] = [
    {
      title: "最新上架",
      subtitle: "最近添加的课程",
      items: latest,
    },
    {
      title: "备受关注",
      subtitle: "最近浏览最多的评价",
      items: discussed,
    },
    {
      title: "褒贬不一",
      subtitle: "评论两极分化大的课程",
      items: polarizing,
      badge: "polarized" as const,
    },
    {
      title: "赞不绝口",
      subtitle: "最近新增点赞最多的评价",
      items: loved,
    },
  ].filter((section) => section.items.length > 0);

  const goToHero = (index: number) => {
    const el = heroRef.current;
    if (!el || heroSlides.length === 0) return;
    const next = (index + heroSlides.length) % heroSlides.length;
    programmaticTargetRef.current = next;
    setHeroIndex(next);
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
    window.setTimeout(() => {
      if (programmaticTargetRef.current === next) {
        programmaticTargetRef.current = null;
      }
    }, 1500);
  };

  const handleHeroScroll = () => {
    const el = heroRef.current;
    if (!el) return;
    const target = programmaticTargetRef.current;
    if (target !== null) {
      if (Math.abs(el.scrollLeft - target * el.clientWidth) < 4) {
        programmaticTargetRef.current = null;
      }
      return;
    }
    const next = Math.round(el.scrollLeft / el.clientWidth);
    setHeroIndex((prev) => (prev === next ? prev : next));
  };

  return (
    <Box sx={{ mb: 5 }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          mb: 1.5,
        }}
      >
        <Typography sx={{ fontWeight: 700 }} variant="h6" >
          精选和推荐
        </Typography>
        <Button component={Link} href="/courses" size="small">
          查看全部课程
        </Button>
      </Box>

      <Grid container spacing={2}>
        {/* Big banner */}
        <Grid size={{ xs: 12, md: 8 }}>
          <Card
            sx={{
              position: "relative",
              overflow: "hidden",
              height: { xs: 380, md: 440 },
              color: "common.white",
              bgcolor: "background.paper",
            }}
          >
            <Box
              ref={heroRef}
              onScroll={handleHeroScroll}
              sx={{
                display: "flex",
                height: "100%",
                overflowX: "auto",
                scrollSnapType: "x mandatory",
                overscrollBehaviorX: "contain",
                scrollbarWidth: "none",
                "&::-webkit-scrollbar": { display: "none" },
              }}
            >
              {heroSlides.map((slide) => {
                const color = getInstituteColor(slide.course.institute);
                const score = averageScore(slide.score);
                return (
                  <Box
                    key={slide.id}
                    sx={{
                      flex: "0 0 100%",
                      scrollSnapAlign: "start",
                      position: "relative",
                      background: `linear-gradient(135deg, ${alpha(color, 0.98)} 0%, ${alpha(color, 0.72)} 48%, ${alpha("#111111", 0.92)} 100%)`,
                    }}
                  >
                    <CardActionArea
                      component={Link}
                      href={`/course/${slide.course.id}#comment-${slide.id}`}
                      sx={{
                        height: "100%",
                        p: { xs: 3, md: 5 },
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "flex-start",
                        justifyContent: "flex-end",
                      }}
                    >
                      <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
                        <Chip
                          size="small"
                          label={slide.course.institute}
                          sx={{
                            bgcolor: "rgba(255,255,255,0.18)",
                            color: "common.white",
                          }}
                        />
                        <Chip
                          size="small"
                          label={`${score.toFixed(1)} 分`}
                          sx={{
                            bgcolor: "rgba(255,255,255,0.9)",
                            color,
                            fontWeight: 700,
                          }}
                        />
                      </Stack>
                      <Typography
                        sx={{
                          fontSize: { xs: 42, md: 76 },
                          fontWeight: 900,
                          lineHeight: 1,
                          letterSpacing: { xs: 1, md: 3 },
                          mb: 2,
                          opacity: 0.95,
                        }}
                      >
                        {slide.course.code}
                      </Typography>
                      <Typography
                        variant="h4"
                        
                        sx={{ fontWeight: 800,
                          mb: 1.5,
                          fontSize: { xs: 22, md: 30 },
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {slide.title || slide.course.name}
                      </Typography>
                      <Typography
                        variant="body1"
                        sx={{
                          maxWidth: 620,
                          opacity: 0.88,
                          mb: 2.5,
                          display: "-webkit-box",
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {excerpt(slide.content, 150)}
                      </Typography>
                      <Stack sx={{ alignItems: "center" }} direction="row" spacing={1.5} >
                        <Typography variant="body2" sx={{ opacity: 0.85 }}>
                          {getUserDisplayName(slide.user, slide.is_anonymous)}
                        </Typography>
                        <Typography variant="body2" sx={{ opacity: 0.6 }}>
                          {timeAgo(slide.post_time)}
                        </Typography>
                        <Chip
                          size="small"
                          label={`${slide.like} 人觉得有用`}
                          sx={{
                            bgcolor: "rgba(255,255,255,0.16)",
                            color: "common.white",
                          }}
                        />
                      </Stack>
                    </CardActionArea>
                  </Box>
                );
              })}
            </Box>

            <Box sx={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
              <Box
                sx={{
                  position: "absolute",
                  width: { xs: 260, md: 420 },
                  height: { xs: 260, md: 420 },
                  borderRadius: "50%",
                  border: "1px solid rgba(255,255,255,0.16)",
                  top: -140,
                  right: -120,
                }}
              />
              <Box
                sx={{
                  position: "absolute",
                  width: { xs: 180, md: 280 },
                  height: { xs: 180, md: 280 },
                  borderRadius: "50%",
                  border: "1px solid rgba(255,255,255,0.12)",
                  bottom: -100,
                  right: 80,
                }}
              />
            </Box>

            {heroSlides.length > 1 && (
              <>
                <IconButton
                  aria-label="上一条精选评价"
                  onClick={(event) => {
                    event.stopPropagation();
                    goToHero(heroIndex - 1);
                  }}
                  sx={{
                    position: "absolute",
                    top: 16,
                    right: 64,
                    color: "common.white",
                    bgcolor: "rgba(0,0,0,0.28)",
                    display: { xs: "none", md: "inline-flex" },
                    "&:hover": { bgcolor: "rgba(0,0,0,0.45)" },
                  }}
                >
                  <ChevronLeftIcon />
                </IconButton>
                <IconButton
                  aria-label="下一条精选评价"
                  onClick={(event) => {
                    event.stopPropagation();
                    goToHero(heroIndex + 1);
                  }}
                  sx={{
                    position: "absolute",
                    top: 16,
                    right: 16,
                    color: "common.white",
                    bgcolor: "rgba(0,0,0,0.28)",
                    display: { xs: "none", md: "inline-flex" },
                    "&:hover": { bgcolor: "rgba(0,0,0,0.45)" },
                  }}
                >
                  <ChevronRightIcon />
                </IconButton>

                <MobileStepper
                  steps={heroSlides.length}
                  activeStep={heroIndex}
                  position="static"
                  variant="dots"
                  backButton={null}
                  nextButton={null}
                  sx={{
                    position: "absolute",
                    right: 14,
                    bottom: 8,
                    width: "auto",
                    minWidth: 0,
                    p: 0.5,
                    bgcolor: "transparent",
                    justifyContent: "center",
                    "& .MuiMobileStepper-dot": {
                      bgcolor: "rgba(255,255,255,0.35)",
                      mx: 0.25,
                    },
                    "& .MuiMobileStepper-dotActive": {
                      bgcolor: "common.white",
                    },
                  }}
                />
              </>
            )}
          </Card>
        </Grid>

        {/* Side panel */}
        <Grid size={{ xs: 12, md: 4 }}>
          <Card
            variant="outlined"
            sx={{ height: "100%", display: "flex", flexDirection: "column" }}
          >
            <CardContent sx={{ pb: 1.5 }}>
              <Typography sx={{ fontWeight: 700 }} variant="h6"  noWrap>
                {activeHero.course.name}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {activeHero.course.code} · 其他评价
              </Typography>
            </CardContent>

            {sideLoading ? (
              <Grid container spacing={1} sx={{ px: 1.5 }}>
                {[0, 1, 2, 3].map((item) => (
                  <Grid size={{ xs: 6 }} key={item}>
                    <Skeleton variant="rounded" height={78} />
                  </Grid>
                ))}
              </Grid>
            ) : sideTiles.length === 0 ? (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ px: 1.5, py: 2 }}
              >
                这门课暂时没有其他评价
              </Typography>
            ) : (
              <Grid container spacing={1} sx={{ px: 1.5 }}>
                {sideTiles.map((item) => (
                  <Grid size={{ xs: 6 }} key={item.id}>
                    <Card
                      variant="outlined"
                      sx={{ height: 78, overflow: "hidden" }}
                    >
                      <CardActionArea
                        component={Link}
                        href={`/course/${item.course.id}#comment-${item.id}`}
                        sx={{ height: "100%", p: 1.25 }}
                      >
                        <Typography sx={{ display: "block" }}
                          variant="caption"
                          color="text.secondary"
                          noWrap
                          
                        >
                          {getUserDisplayName(item.user, item.is_anonymous)}
                        </Typography>
                        <Typography
                          variant="body2"
                          
                          sx={{ fontWeight: 500,
                            mt: 0.5,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          }}
                        >
                          {item.title || excerpt(item.content, 36)}
                        </Typography>
                      </CardActionArea>
                    </Card>
                  </Grid>
                ))}
              </Grid>
            )}

            <Box sx={{ flexGrow: 1 }} />
            <Divider sx={{ mt: 1.5 }} />
            <Stack direction="row" spacing={1.5}  sx={{ alignItems: "center", p: 2 }}>
              <TrendingUpIcon color="success" />
              <Box>
                <Typography sx={{ display: "block" }} variant="caption" color="text.secondary" >
                  热议
                </Typography>
                <Typography sx={{ fontWeight: 700 }} variant="body2" >
                  {activeHero.like} 人觉得有用 · {activeHero.dislike} 人反对
                </Typography>
              </Box>
            </Stack>
          </Card>
        </Grid>
      </Grid>

      {/* Rails */}
      <Grid container spacing={4} sx={{ mt: 1 }}>
        {sections.map((section) => (
          <Grid size={{ xs: 12, md: section.items.length > 2 ? 6 : 12 }} key={section.title}>
            <Box
              sx={{
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "space-between",
                mb: 1.5,
              }}
            >
              <Box>
                <Typography sx={{ fontWeight: 700 }} variant="h6" >
                  {section.title}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {section.subtitle}
                </Typography>
              </Box>
              <Button component={Link} href="/courses" size="small">
                查看更多
              </Button>
            </Box>

            <Grid container spacing={1.5}>
              {section.items.map((item) => {
                const color = getInstituteColor(item.course.institute);
                const score = averageScore(item.score);
                return (
                  <Grid size={{ xs: 6 }} key={item.id}>
                    <Card variant="outlined" sx={{ height: "100%" }}>
                      <CardActionArea
                        component={Link}
                        href={`/course/${item.course.id}#comment-${item.id}`}
                        sx={{ height: "100%" }}
                      >
                        <Box
                          sx={{
                            height: 92,
                            px: 1.5,
                            py: 1.25,
                            display: "flex",
                            alignItems: "flex-end",
                            justifyContent: "space-between",
                            background: `linear-gradient(135deg, ${alpha(color, 0.95)}, ${alpha(color, 0.55)})`,
                          }}
                        >
                          <Typography
                            variant="h5"
                            
                            sx={{ fontWeight: 900, color: "common.white", letterSpacing: 1 }}
                          >
                            {item.course.code}
                          </Typography>
                          <Chip
                            size="small"
                            label={
                              section.badge === "polarized"
                                ? "两极"
                                : `${score.toFixed(1)} 分`
                            }
                            sx={{
                              bgcolor: alpha("#fff", 0.92),
                              color:
                                section.badge === "polarized"
                                  ? "#ed6c02"
                                  : scoreTone(score),
                              fontWeight: 700,
                            }}
                          />
                        </Box>
                        <CardContent sx={{ p: 1.5, "&:last-child": { pb: 1.5 } }}>
                          <Typography sx={{ fontWeight: 700 }} variant="subtitle2"  noWrap>
                            {item.course.name}
                          </Typography>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{
                              mt: 0.5,
                              minHeight: 40,
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                            }}
                          >
                            {item.title || excerpt(item.content, 56)}
                          </Typography>
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ mt: 1, display: "block" }}
                            noWrap
                          >
                            {item.semester
                              ? `${semesterToReadable(item.semester)} · `
                              : ""}
                            {getUserDisplayName(item.user, item.is_anonymous)}
                          </Typography>
                        </CardContent>
                      </CardActionArea>
                    </Card>
                  </Grid>
                );
              })}
            </Grid>
          </Grid>
        ))}
      </Grid>
    </Box>
  );
}
