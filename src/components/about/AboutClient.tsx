"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import Container from "@mui/material/Container";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Typography from "@mui/material/Typography";
import Divider from "@mui/material/Divider";
import Avatar from "@mui/material/Avatar";
import Grid from "@mui/material/Grid";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import LinearProgress from "@mui/material/LinearProgress";
import MuiLink from "@mui/material/Link";
import { alpha, useTheme } from "@mui/material/styles";

import SchoolIcon from "@mui/icons-material/School";
import ForumIcon from "@mui/icons-material/Forum";
import BarChartIcon from "@mui/icons-material/BarChart";
import TouchAppIcon from "@mui/icons-material/TouchApp";
import HistoryEduOutlinedIcon from "@mui/icons-material/HistoryEduOutlined";
import VolunteerActivismOutlinedIcon from "@mui/icons-material/VolunteerActivismOutlined";
import InsightsRoundedIcon from "@mui/icons-material/InsightsRounded";

import type { AboutStats, InstituteStat } from "@/server/db/queries";
import type { ChangelogEntry } from "@/lib/changelog";
import { getInstituteAbbr, getInstituteColor } from "@/constants/institutes";
import AboutHero from "./AboutHero";
import ChangelogDialog from "./ChangelogDialog";
import {
  startSwarmBuild,
  adaptInstituteColor,
  getCoursebenchSwarmAgents,
  getFoundingSchoolAgents,
  getMainInstituteAgents,
  MAIN_INSTITUTE_NAMES,
  type SwarmController,
  type SwarmPhase,
} from "./swarmEngine";

export interface ResolvedPerson {
  name: string;
  role?: string;
  avatarUrl: string;
  homeUrl: string;
}

interface AboutClientProps {
  stats: AboutStats;
  changelogs: ChangelogEntry[];
  v2Contributors: ResolvedPerson[];
  v1Contributors: ResolvedPerson[];
  cooperationSponsors: ResolvedPerson[];
  individualSponsors: ResolvedPerson[];
}

const FEATURE_META = [
  {
    icon: SchoolIcon,
    title: "真实评价",
    desc: "Real Comments",
  },
  {
    icon: ForumIcon,
    title: "畅所欲言",
    desc: "Free Discussion",
  },
  {
    icon: BarChartIcon,
    title: "多维评分",
    desc: "Comprehensive Grading",
  },
  {
    icon: TouchAppIcon,
    title: "简明易用",
    desc: "User Friendly",
  },
];

/**
 * Waits until an element is both in the viewport and its closest
 * `[data-swarm-block]` ancestor has finished revealing, then flips `true`.
 */
function useRevealAfterSwarm(ref: React.RefObject<HTMLElement | null>): boolean {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const swarmHost = el.closest<HTMLElement>("[data-swarm-block]");
    let done = false;
    let inView = false;
    let hostReady = !swarmHost || swarmHost.dataset.swarmBuilt === "1";

    const tryReveal = () => {
      if (done || !inView || !hostReady) return;
      done = true;
      requestAnimationFrame(() => {
        setRevealed(true);
      });
    };

    const checkRect = () => {
      const r = el.getBoundingClientRect();
      if (r.top < (window.innerHeight || 900) + 60 && r.bottom > -40) {
        inView = true;
        tryReveal();
      }
    };

    const onHostBuilt = () => {
      hostReady = true;
      tryReveal();
    };

    if (swarmHost) {
      swarmHost.addEventListener("swarm-built", onHostBuilt);
    }

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          inView = true;
          tryReveal();
        }
      },
      { rootMargin: "60px 0px 60px 0px", threshold: 0 },
    );
    io.observe(el);

    const raf = requestAnimationFrame(checkRect);
    window.addEventListener("scroll", checkRect, { passive: true });
    window.addEventListener("resize", checkRect, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      if (swarmHost) {
        swarmHost.removeEventListener("swarm-built", onHostBuilt);
      }
      io.disconnect();
      window.removeEventListener("scroll", checkRect);
      window.removeEventListener("resize", checkRect);
    };
  }, [ref]);

  return revealed;
}

/**
 * Smoothly counts from 0 to `target` once `active` turns true.
 */
function useCountUp(target: number, active: boolean, durationMs = 760): number {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!active) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || target <= 0) {
      const raf = requestAnimationFrame(() => setValue(target));
      return () => cancelAnimationFrame(raf);
    }

    let rafId = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      }
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, active, durationMs]);

  return value;
}

const CARD_OFFSETS: readonly { x: number; y: number; rot: number }[] = [
  { x: -160, y: 24, rot: -4.5 },
  { x: 160, y: 22, rot: 4.5 },
  { x: -110, y: 68, rot: -3.2 },
  { x: 110, y: 68, rot: 3.2 },
  { x: -140, y: -32, rot: -3.5 },
  { x: 140, y: -32, rot: 3.5 },
];

function PersonChipCard({
  person,
  accentColor,
  index,
  revealed,
}: {
  person: ResolvedPerson;
  accentColor?: string;
  index: number;
  revealed: boolean;
}) {
  const theme = useTheme();
  const hasLink = person.homeUrl && person.homeUrl !== "#";
  const offset = CARD_OFFSETS[index % CARD_OFFSETS.length];
  const delayMs = Math.min(index * 48, 1050);

  return (
    <Box
      sx={{
        opacity: revealed ? 1 : 0,
        transform: revealed
          ? "translate3d(0, 0, 0) scale(1) rotate(0deg)"
          : `translate3d(${offset.x}px, ${offset.y}px, 0) scale(0.86) rotate(${offset.rot}deg)`,
        transition: `transform 680ms cubic-bezier(0.18, 1.08, 0.32, 1) ${delayMs}ms, opacity 460ms ease-out ${delayMs}ms`,
        willChange: revealed ? "auto" : "transform, opacity",
        "@media (prefers-reduced-motion: reduce)": {
          opacity: 1,
          transform: "none",
          transition: "none",
        },
      }}
    >
      <Paper
        variant="outlined"
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1.25,
          px: 1.5,
          py: 1,
          borderRadius: 2.5,
          transition: "border-color 0.2s, transform 0.18s, box-shadow 0.18s",
          "&:hover": {
            borderColor: accentColor ?? theme.palette.primary.main,
            transform: "translateY(-2px)",
            boxShadow: theme.shadows[2],
          },
        }}
      >
        <Avatar
          src={person.avatarUrl || undefined}
          alt={person.name}
          sx={{
            width: 34,
            height: 34,
            fontSize: "0.85rem",
            bgcolor: accentColor ? alpha(accentColor, 0.16) : undefined,
            color: accentColor ?? undefined,
          }}
        >
          {person.name[0]}
        </Avatar>
        <Box sx={{ minWidth: 0 }}>
          {person.role && (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{
                lineHeight: 1.2,
                fontWeight: 600,
                display: "block",
                fontSize: "0.7rem",
              }}
            >
              {person.role}
            </Typography>
          )}
          {hasLink ? (
            <MuiLink
              href={person.homeUrl}
              target="_blank"
              rel="noopener noreferrer"
              underline="hover"
              color="text.primary"
              variant="body2"
              sx={{ fontWeight: 600 }}
            >
              {person.name}
            </MuiLink>
          ) : (
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {person.name}
            </Typography>
          )}
        </Box>
      </Paper>
    </Box>
  );
}

function AnimatedPersonGrid({
  people,
  accentColor,
  mt = 0,
}: {
  people: ResolvedPerson[];
  accentColor?: string;
  mt?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const revealed = useRevealAfterSwarm(containerRef);

  return (
    <Box
      ref={containerRef}
      sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, mt }}
    >
      {people.map((person, idx) => (
        <PersonChipCard
          key={person.name}
          person={person}
          accentColor={accentColor}
          index={idx}
          revealed={revealed}
        />
      ))}
    </Box>
  );
}

function CommunityOverviewBody({
  stats,
  coveragePct,
}: {
  stats: AboutStats;
  coveragePct: number;
}) {
  const theme = useTheme();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const revealed = useRevealAfterSwarm(bodyRef);

  const animPct = useCountUp(coveragePct, revealed, 820);
  const animCommented = useCountUp(stats.commentedCourseCount, revealed, 820);
  const animTotalCourses = useCountUp(stats.courseCount, revealed, 820);
  const animTeachers = useCountUp(stats.teacherCount, revealed, 760);
  const animInstitutes = useCountUp(stats.institutes.length, revealed, 620);

  return (
    <Box
      ref={bodyRef}
      sx={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Box>
        <Stack
          direction="row"
          sx={{ justifyContent: "space-between", alignItems: "baseline", mb: 0.75 }}
        >
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            课程评价覆盖率
          </Typography>
          <Typography
            variant="subtitle2"
            color="primary"
            sx={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}
          >
            {animPct}%（{animCommented.toLocaleString("zh-CN")} /{" "}
            {animTotalCourses.toLocaleString("zh-CN")} 门）
          </Typography>
        </Stack>
        <LinearProgress
          variant="determinate"
          value={revealed ? coveragePct : 0}
          sx={{
            height: 8,
            borderRadius: 4,
            bgcolor: alpha(theme.palette.primary.main, 0.12),
            "& .MuiLinearProgress-bar": {
              borderRadius: 4,
              transition: "transform 850ms cubic-bezier(0.22, 1, 0.36, 1)",
            },
          }}
        />
      </Box>

      {/* Flexible centered divider compensating remaining vertical space */}
      <Box
        sx={{
          flex: 1,
          minHeight: 28,
          display: "flex",
          alignItems: "center",
        }}
      >
        <Divider sx={{ width: "100%" }} />
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(2, 1fr)",
          gap: 2,
        }}
      >
        <Box
          sx={{
            opacity: revealed ? 1 : 0,
            transform: revealed ? "translateY(0)" : "translateY(10px)",
            transition:
              "opacity 450ms ease-out 120ms, transform 520ms cubic-bezier(0.22, 1, 0.36, 1) 120ms",
          }}
        >
          <Typography
            variant="h5"
            sx={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}
          >
            {animTeachers.toLocaleString("zh-CN")}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            位授课教师
          </Typography>
        </Box>
        <Box
          sx={{
            opacity: revealed ? 1 : 0,
            transform: revealed ? "translateY(0)" : "translateY(10px)",
            transition:
              "opacity 450ms ease-out 220ms, transform 520ms cubic-bezier(0.22, 1, 0.36, 1) 220ms",
          }}
        >
          <Typography
            variant="h5"
            sx={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}
          >
            {animInstitutes}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            个覆盖院所
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

function AnimatedBarColumn({
  inst,
  index,
  maxStack,
  revealed,
  isDark,
}: {
  inst: InstituteStat;
  index: number;
  maxStack: number;
  revealed: boolean;
  isDark: boolean;
}) {
  const rawColor = getInstituteColor(inst.institute);
  const barColor = adaptInstituteColor(rawColor, isDark);
  const abbr = getInstituteAbbr(inst.institute);

  const totalH = Math.max(
    22,
    Math.round(((inst.commentCount + inst.courseCount) / maxStack) * 116),
  );
  const commentH =
    inst.commentCount > 0
      ? Math.max(
          10,
          Math.round(
            (inst.commentCount /
              Math.max(1, inst.commentCount + inst.courseCount)) *
              totalH,
          ),
        )
      : 0;
  const courseCapH = Math.max(8, totalH - commentH);
  const delayMs = index * 55;
  const animatedCount = useCountUp(inst.commentCount, revealed, 700 + delayMs);

  return (
    <Tooltip
      arrow
      title={`${inst.institute}：${inst.courseCount} 门课程 · ${inst.commentCount} 条评价`}
    >
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 0.75,
          cursor: "default",
        }}
      >
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{
            fontSize: "0.68rem",
            fontVariantNumeric: "tabular-nums",
            fontWeight: 600,
            opacity: revealed ? 1 : 0,
            transform: revealed ? "translateY(0)" : "translateY(6px)",
            transition: `opacity 380ms ease-out ${delayMs + 120}ms, transform 420ms ease-out ${delayMs + 120}ms`,
          }}
        >
          {animatedCount}
        </Typography>
        <Box
          sx={{
            width: "100%",
            maxWidth: 42,
            height: commentH + courseCapH,
            borderRadius: "8px 8px 4px 4px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-end",
            overflow: "hidden",
            transformOrigin: "bottom center",
            transform: revealed ? "scaleY(1)" : "scaleY(0.04)",
            opacity: revealed ? 1 : 0,
            transition: `transform 640ms cubic-bezier(0.22, 1.08, 0.36, 1) ${delayMs}ms, opacity 320ms ease-out ${delayMs}ms`,
            "@media (prefers-reduced-motion: reduce)": {
              transform: "none",
              opacity: 1,
              transition: "none",
            },
            "&:hover": {
              transform: "translateY(-3px) scaleY(1)",
            },
          }}
        >
          <Box
            sx={{
              width: "100%",
              height: courseCapH,
              bgcolor: alpha(barColor, isDark ? 0.34 : 0.24),
            }}
          />
          {commentH > 0 && (
            <Box
              sx={{
                width: "100%",
                height: commentH,
                bgcolor: barColor,
              }}
            />
          )}
        </Box>
        <Typography
          variant="caption"
          sx={{
            fontWeight: 700,
            fontSize: "0.72rem",
            color: "text.primary",
          }}
        >
          {abbr}
        </Typography>
      </Box>
    </Tooltip>
  );
}

function InstituteChartBody({
  institutes,
  isDark,
}: {
  institutes: InstituteStat[];
  isDark: boolean;
}) {
  const chartRef = useRef<HTMLDivElement | null>(null);
  const revealed = useRevealAfterSwarm(chartRef);
  const maxStack = Math.max(
    1,
    ...institutes.map((i) => i.commentCount + i.courseCount),
  );

  return (
    <Box
      ref={chartRef}
      sx={{
        display: "grid",
        gridTemplateColumns: `repeat(${Math.max(1, institutes.length)}, minmax(0, 1fr))`,
        gap: { xs: 1, sm: 1.5 },
        alignItems: "end",
        minHeight: 152,
        pt: 0.5,
      }}
    >
      {institutes.map((inst, idx) => (
        <AnimatedBarColumn
          key={inst.institute}
          inst={inst}
          index={idx}
          maxStack={maxStack}
          revealed={revealed}
          isDark={isDark}
        />
      ))}
    </Box>
  );
}

export default function AboutClient({
  stats,
  changelogs,
  v2Contributors,
  v1Contributors,
  cooperationSponsors,
  individualSponsors,
}: AboutClientProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const currentVersion = process.env.NEXT_PUBLIC_VERSION ?? changelogs[0]?.version ?? "dev";

  const rootRef = useRef<HTMLDivElement | null>(null);
  const swarmRef = useRef<SwarmController | null>(null);
  const isDarkRef = useRef(isDark);

  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);

  const [swarmPhase, setSwarmPhase] = useState<SwarmPhase>("done");
  const [replayVersion, setReplayVersion] = useState(0);
  const [changelogOpen, setChangelogOpen] = useState(false);

  const isBuilding = swarmPhase === "building";
  const isWaitingScroll = swarmPhase === "waiting_scroll";

  const launchSwarm = useCallback((forceMotion: boolean) => {
    const root = rootRef.current;
    if (!root) return;

    swarmRef.current?.destroy();

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced && !forceMotion) {
      setSwarmPhase("done");
      return;
    }

    setSwarmPhase("building");
    const controller = startSwarmBuild({
      root,
      agents: getCoursebenchSwarmAgents(isDarkRef.current),
      speed: 0.95,
      typeSpeed: 1.08,
      forceMotion,
      onProgress: (_built, _total, phase) => {
        setSwarmPhase(phase);
      },
      onDone: () => {
        setSwarmPhase("done");
      },
    });
    swarmRef.current = controller;
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      launchSwarm(false);
    });
    return () => {
      cancelAnimationFrame(raf);
      swarmRef.current?.destroy();
    };
  }, [launchSwarm]);

  const handleReplay = () => {
    setReplayVersion((v) => v + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
    window.setTimeout(() => {
      launchSwarm(true);
    }, 180);
  };

  // Strictly the 8 main institutes (exclude "其他学院" and non-main departments)
  const instMap = new Map(stats.institutes.map((i) => [i.institute, i]));
  const mainInstitutes: InstituteStat[] = MAIN_INSTITUTE_NAMES.map((name) => ({
    institute: name,
    courseCount: instMap.get(name)?.courseCount ?? 0,
    commentCount: instMap.get(name)?.commentCount ?? 0,
  })).sort(
    (a, b) => b.commentCount - a.commentCount || b.courseCount - a.courseCount,
  );

  const eightInstituteAgents = getMainInstituteAgents(isDark);
  const foundingAgents = getFoundingSchoolAgents(isDark);

  const coveragePct =
    stats.courseCount > 0
      ? Math.min(
          100,
          Math.round((stats.commentedCourseCount / stats.courseCount) * 100),
        )
      : 0;

  return (
    <Box
      ref={rootRef}
      sx={{
        position: "relative",
        overflowX: "clip",
        transition: "background-image 0.3s ease",
        backgroundImage:
          isBuilding || isWaitingScroll
            ? `radial-gradient(${alpha(
                theme.palette.text.primary,
                isDark ? 0.14 : 0.11,
              )} 1px, transparent 1.4px)`
            : "none",
        backgroundSize: "22px 22px",
      }}
    >
      <Container maxWidth="lg" sx={{ py: { xs: 3, md: 5 }, pb: 8 }}>
        {/* 1. Hero Section */}
        <AboutHero
          stats={stats}
          isBuilding={isBuilding}
          onReplaySwarm={handleReplay}
          onOpenChangelog={() => setChangelogOpen(true)}
        />

        {/* 2. Real Database Aggregate Stats Bento */}
        <Box sx={{ mt: { xs: 2, md: 4 }, mb: 7 }}>
          <Grid container spacing={3}>
            {/* Left Bento Card: Community Pulse Overview */}
            <Grid size={{ xs: 12, md: 5 }}>
              <Card
                variant="outlined"
                data-swarm-block=""
                sx={{ height: "100%", borderRadius: 3 }}
              >
                <CardContent
                  sx={{
                    p: 3,
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: "center", mb: 0.75 }}
                  >
                    <InsightsRoundedIcon color="primary" fontSize="small" />
                    <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                      社区共创全景
                    </Typography>
                  </Stack>

                  <Typography
                    variant="body2"
                    color="text.secondary"
                    data-swarm-block=""
                    sx={{ mb: 2.5 }}
                  >
                    来自全校同学的每一份真实记录，汇聚成一个真实可靠、不断完善的多维课程评价信息库
                  </Typography>

                  <CommunityOverviewBody
                    key={`overview-${replayVersion}`}
                    stats={stats}
                    coveragePct={coveragePct}
                  />
                </CardContent>
              </Card>
            </Grid>

            {/* Right Bento Card: 8 Main Institutes Distribution */}
            <Grid size={{ xs: 12, md: 7 }}>
              <Card
                variant="outlined"
                data-swarm-block=""
                sx={{ height: "100%", borderRadius: 3 }}
              >
                <CardContent
                  sx={{
                    p: 3,
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                  }}
                >
                  <Stack
                    direction={{ xs: "column", sm: "row" }}
                    spacing={1}
                    sx={{
                      justifyContent: "space-between",
                      alignItems: { xs: "flex-start", sm: "center" },
                      mb: 2.5,
                    }}
                  >
                    <Stack direction="row" spacing={1.25} sx={{ alignItems: "center" }}>
                      {/* 8-color institute pixel emblem */}
                      <Box
                        aria-hidden="true"
                        sx={{
                          display: "grid",
                          gridTemplateColumns: "repeat(4, 6px)",
                          gap: "2px",
                          p: 0.6,
                          borderRadius: 1.25,
                          bgcolor: "background.default",
                          border: 1,
                          borderColor: "divider",
                        }}
                      >
                        {eightInstituteAgents.map((a) => (
                          <Box
                            key={a.name}
                            sx={{
                              width: 6,
                              height: 6,
                              borderRadius: "1.5px",
                              bgcolor: a.color,
                            }}
                          />
                        ))}
                      </Box>
                      <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                        各院所课程与评价分布
                      </Typography>
                    </Stack>

                    <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                        <Box
                          sx={{
                            width: 10,
                            height: 10,
                            borderRadius: "3px",
                            bgcolor: "primary.main",
                          }}
                        />
                        <Typography variant="caption" color="text.secondary">
                          评课数
                        </Typography>
                      </Stack>
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                        <Box
                          sx={{
                            width: 10,
                            height: 10,
                            borderRadius: "3px",
                            bgcolor: alpha(theme.palette.primary.main, 0.28),
                          }}
                        />
                        <Typography variant="caption" color="text.secondary">
                          课程数
                        </Typography>
                      </Stack>
                    </Stack>
                  </Stack>

                  <InstituteChartBody
                    key={`chart-${replayVersion}`}
                    institutes={mainInstitutes}
                    isDark={isDark}
                  />
                </CardContent>
              </Card>
            </Grid>
          </Grid>
        </Box>

        {/* 3. Core Features (4 founding school colors: SPST, SLST, SIST, SEM) */}
        <Box sx={{ mb: 8 }}>
          <Grid container spacing={2.5}>
            {FEATURE_META.map((f, idx) => {
              const Icon = f.icon;
              const accent = foundingAgents[idx % foundingAgents.length].color;
              return (
                <Grid size={{ xs: 12, sm: 6, md: 3 }} key={f.title}>
                  <Card
                    variant="outlined"
                    data-swarm-block=""
                    sx={{
                      height: "100%",
                      borderRadius: 3,
                      transition: "border-color 0.2s, box-shadow 0.2s",
                      "&:hover": {
                        borderColor: alpha(accent, 0.65),
                        boxShadow: theme.shadows[2],
                      },
                    }}
                  >
                    <CardContent sx={{ p: 2.5, textAlign: "center" }}>
                      <Box
                        sx={{
                          width: 44,
                          height: 44,
                          borderRadius: 2,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          bgcolor: alpha(accent, isDark ? 0.18 : 0.1),
                          color: accent,
                          mb: 1.5,
                        }}
                      >
                        <Icon />
                      </Box>
                      <Typography
                        variant="subtitle1"
                        data-swarm-block=""
                        sx={{ fontWeight: 700 }}
                      >
                        {f.title}
                      </Typography>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        data-swarm-block=""
                        sx={{
                          display: "inline-block",
                          fontFamily: "var(--font-mono), monospace",
                          mt: 0.25,
                        }}
                      >
                        {f.desc}
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
              );
            })}
          </Grid>
        </Box>

        <Divider sx={{ my: 6 }} />

        {/* 4. Co-Creation Ledger: V2 & V1 Contributors + Sponsors */}
        <Box sx={{ mb: 6 }}>
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: "center", mb: 1 }}
            data-swarm-block=""
          >
            <HistoryEduOutlinedIcon color="primary" fontSize="small" />
            <Typography
              variant="overline"
              sx={{
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: "primary.main",
              }}
            >
              CO-CREATION LEDGER
            </Typography>
          </Stack>
          <Typography
            variant="h4"
            sx={{ fontWeight: 800, letterSpacing: "-0.02em", mb: 1 }}
            data-swarm-block=""
          >
            一起搭建 CourseBench 的同学们
          </Typography>
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ mb: 4 }}
            data-swarm-block=""
          >
            从 V1 初代诞生到 V2 全面迭代，感谢每一位写代码、做设计、整理数据与维护服务的共创者。
          </Typography>

          {/* V2 Contributors */}
          <Paper
            variant="outlined"
            data-swarm-block=""
            sx={{ p: { xs: 2.5, sm: 3 }, borderRadius: 3, mb: 3 }}
          >
            <Stack
              direction="row"
              spacing={1.25}
              sx={{ alignItems: "center", mb: 2 }}
            >
              <Chip
                label="V2"
                size="small"
                color="primary"
                sx={{ fontWeight: 800, height: 24 }}
              />
              <Typography
                variant="h6"
                data-swarm-block=""
                sx={{ fontWeight: 700 }}
              >
                V2 开发人员
              </Typography>
            </Stack>
            <AnimatedPersonGrid
              key={`v2-${replayVersion}`}
              people={v2Contributors}
              accentColor={foundingAgents[2].color}
            />
          </Paper>

          {/* V1 Contributors */}
          <Paper
            variant="outlined"
            data-swarm-block=""
            sx={{ p: { xs: 2.5, sm: 3 }, borderRadius: 3, mb: 3 }}
          >
            <Stack
              direction="row"
              spacing={1.25}
              sx={{ alignItems: "center", mb: 1 }}
            >
              <Chip
                label="V1"
                size="small"
                variant="outlined"
                sx={{ fontWeight: 800, height: 24 }}
              />
              <Typography
                variant="h6"
                data-swarm-block=""
                sx={{ fontWeight: 700 }}
              >
                V1 开发人员
              </Typography>
              <Typography variant="caption" color="text.secondary">
                （{v1Contributors.length} 位成员）
              </Typography>
            </Stack>
            <Typography
              variant="body2"
              color="text.secondary"
              data-swarm-block=""
              sx={{ mb: 2.5 }}
            >
              感谢所有曾为 CourseBench 做出贡献的成员！
            </Typography>
            <AnimatedPersonGrid
              key={`v1-${replayVersion}`}
              people={v1Contributors}
            />
          </Paper>

          {/* Sponsors */}
          {(cooperationSponsors.length > 0 || individualSponsors.length > 0) && (
            <Paper
              variant="outlined"
              data-swarm-block=""
              sx={{ p: { xs: 2.5, sm: 3 }, borderRadius: 3 }}
            >
              <Stack
                direction="row"
                spacing={1}
                sx={{ alignItems: "center", mb: 2 }}
              >
                <VolunteerActivismOutlinedIcon color="primary" fontSize="small" />
                <Typography
                  variant="h6"
                  data-swarm-block=""
                  sx={{ fontWeight: 700 }}
                >
                  友情赞助
                </Typography>
              </Stack>

              {cooperationSponsors.length > 0 && (
                <AnimatedPersonGrid
                  key={`coop-${replayVersion}`}
                  people={cooperationSponsors}
                  accentColor={foundingAgents[0].color}
                />
              )}

              {individualSponsors.length > 0 && (
                <AnimatedPersonGrid
                  key={`indiv-${replayVersion}`}
                  people={individualSponsors}
                  mt={2}
                />
              )}
            </Paper>
          )}
        </Box>

        <Divider sx={{ my: 5 }} />

        {/* 5. Policies */}
        <Box sx={{ textAlign: "center" }}>
          <Typography variant="h6" sx={{ fontWeight: 700 }} gutterBottom>
            社区规范与协议
          </Typography>
          <Stack
            direction="row"
            spacing={3}
            sx={{ justifyContent: "center", mt: 1 }}
          >
            <MuiLink component={Link} href="/terms-of-service" underline="hover">
              用户协议
            </MuiLink>
            <MuiLink component={Link} href="/privacy-policy" underline="hover">
              隐私政策
            </MuiLink>
          </Stack>
        </Box>
      </Container>

      {/* Responsive Changelog Dialog (Modal on desktop, fullScreen on mobile) */}
      <ChangelogDialog
        open={changelogOpen}
        onClose={() => setChangelogOpen(false)}
        entries={changelogs}
        currentVersion={currentVersion}
      />
    </Box>
  );
}
