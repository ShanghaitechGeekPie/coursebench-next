"use client";

import { useState, useEffect, useRef } from "react";
import Box from "@mui/material/Box";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import { alpha, useTheme } from "@mui/material/styles";

import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import HistoryRoundedIcon from "@mui/icons-material/HistoryRounded";

import type { AboutStats } from "@/server/db/queries";
import {
  getFoundingSchoolAgents,
  getMainInstituteAgents,
} from "./swarmEngine";

interface AboutHeroProps {
  stats: AboutStats;
  isBuilding: boolean;
  onReplaySwarm: () => void;
  onOpenChangelog: () => void;
}

function buildEightInstituteGradient(isDark: boolean): string {
  const agents = getMainInstituteAgents(isDark);
  return `linear-gradient(90deg, ${agents
    .map((a, idx) => {
      const start = (idx / agents.length) * 100;
      const end = ((idx + 1) / agents.length) * 100;
      return `${a.color} ${start.toFixed(2)}% ${end.toFixed(2)}%`;
    })
    .join(", ")})`;
}

function formatNumber(n: number): string {
  return n.toLocaleString("zh-CN");
}

export default function AboutHero({
  stats,
  isBuilding,
  onReplaySwarm,
  onOpenChangelog,
}: AboutHeroProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const version = process.env.NEXT_PUBLIC_VERSION ?? "dev";

  // Four founding schools (SPST, SLST, SIST, SEM) for stat card accents
  const foundingAgents = getFoundingSchoolAgents(isDark);
  // All 8 main institutes for the underline & 8-color blinking caret
  const eightInstituteAgents = getMainInstituteAgents(isDark);
  const castGradient = buildEightInstituteGradient(isDark);

  // Blinking caret state: appears immediately once "best bench." finishes typing.
  const benchRef = useRef<HTMLSpanElement | null>(null);
  const [benchBuilt, setBenchBuilt] = useState(false);
  const [caretPhase, setCaretPhase] = useState(0);

  useEffect(() => {
    const el = benchRef.current;
    if (!el) return;

    const onBuilt = () => setBenchBuilt(true);
    const onReset = () => setBenchBuilt(false);
    el.addEventListener("swarm-built", onBuilt);
    el.addEventListener("swarm-reset", onReset);

    const raf = requestAnimationFrame(() => {
      if (el.dataset.swarmBuilt === "1") setBenchBuilt(true);
    });

    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("swarm-built", onBuilt);
      el.removeEventListener("swarm-reset", onReset);
    };
  }, []);

  useEffect(() => {
    if (!benchBuilt) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setCaretPhase((p) => (p + 1) % (eightInstituteAgents.length * 2));
    }, 540);
    return () => window.clearInterval(timer);
  }, [benchBuilt, eightInstituteAgents.length]);

  const caretVisible = caretPhase % 2 === 0;
  const caretColor =
    eightInstituteAgents[Math.floor(caretPhase / 2) % eightInstituteAgents.length]
      .color;

  const heroStats = [
    {
      label: "收录课程",
      value: formatNumber(stats.courseCount),
      color: foundingAgents[0].color, // SPST
    },
    {
      label: "累计评价",
      value: formatNumber(stats.commentCount),
      color: foundingAgents[1].color, // SLST
    },
    {
      label: "互动回复",
      value: formatNumber(stats.replyCount),
      color: foundingAgents[2].color, // SIST
    },
    {
      label: "注册同学",
      value: formatNumber(stats.userCount),
      color: foundingAgents[3].color, // SEM
    },
  ];

  return (
    <Box
      sx={{
        textAlign: "center",
        maxWidth: 780,
        mx: "auto",
        pt: { xs: 3, md: 5 },
        pb: { xs: 4, md: 6 },
      }}
    >
      {/* Hero Display Headline — Pure Geist, unified bold weight & size, italic highlight */}
      <Typography
        variant="h2"
        component="h1"
        sx={{
          fontFamily: "var(--font-geist-sans), -apple-system, BlinkMacSystemFont, sans-serif",
          fontWeight: 800,
          fontSize: { xs: "2.65rem", sm: "3.75rem", md: "4.5rem" },
          lineHeight: 1.06,
          letterSpacing: "-0.04em",
          mb: 2.5,
        }}
      >
        <Box component="span" data-swarm-block="" sx={{ display: "inline-block" }}>
          To be the
        </Box>{" "}
        <Box
          ref={benchRef}
          component="span"
          data-swarm-block=""
          sx={{
            fontStyle: "italic",
            backgroundImage: castGradient,
            backgroundRepeat: "no-repeat",
            backgroundSize: "100% 0.11em",
            backgroundPosition: "0 96%",
            pb: "0.06em",
            pr: "0.04em",
            display: "inline-block",
          }}
        >
          best bench.
        </Box>
        <Box
          component="span"
          aria-hidden="true"
          sx={{
            display: "inline-block",
            width: "0.075em",
            height: "0.82em",
            ml: "0.08em",
            verticalAlign: "-0.05em",
            bgcolor: caretColor,
            opacity: !benchBuilt ? 0 : caretVisible ? 1 : 0,
            transition: "opacity 120ms ease",
            "@media (prefers-reduced-motion: reduce)": {
              opacity: benchBuilt ? 1 : 0,
            },
          }}
        />
      </Typography>

      {/* Subtitle — plain text block dragged & typed live with cursor caret */}
      <Typography
        variant="h6"
        color="text.secondary"
        data-swarm-block=""
        sx={{
          fontFamily: "var(--font-geist-sans), 'Noto Sans SC', sans-serif",
          fontWeight: 400,
          lineHeight: 1.7,
          letterSpacing: "0.01em",
          maxWidth: 620,
          mx: "auto",
          fontSize: { xs: "1.02rem", sm: "1.18rem" },
        }}
      >
        一个真实可靠、不断完善的多维课程评价信息库。
      </Typography>

      {/* Action Buttons */}
      <Stack
        direction="row"
        spacing={1.5}
        useFlexGap
        sx={{ justifyContent: "center", flexWrap: "wrap", mt: 3.5 }}
      >
        <Button
          data-swarm-block=""
          variant="contained"
          size="large"
          disableElevation
          startIcon={<HistoryRoundedIcon />}
          onClick={onOpenChangelog}
          sx={{ borderRadius: 2, px: 3, fontWeight: 600 }}
        >
          {`v${version} 更新日志`}
        </Button>
        <Button
          data-swarm-block=""
          variant="outlined"
          size="large"
          startIcon={<PlayArrowRoundedIcon />}
          onClick={onReplaySwarm}
          disabled={isBuilding}
          sx={{ borderRadius: 2, px: 2.5, fontWeight: 600 }}
        >
          {isBuilding ? "正在共创拼装..." : "重播共创动画"}
        </Button>
      </Stack>

      {/* Live aggregate stats cards (colored by the 4 founding schools) */}
      <Box
        sx={{
          mt: 5,
          display: "grid",
          gridTemplateColumns: { xs: "repeat(2, 1fr)", sm: "repeat(4, 1fr)" },
          gap: 2,
        }}
      >
        {heroStats.map((item) => (
          <Paper
            key={item.label}
            variant="outlined"
            data-swarm-block=""
            sx={{
              px: 2,
              py: 1.75,
              borderRadius: 2.5,
              textAlign: "left",
              bgcolor: isDark
                ? alpha(theme.palette.background.paper, 0.85)
                : theme.palette.background.paper,
              borderColor: alpha(item.color, isDark ? 0.38 : 0.28),
            }}
          >
            <Stack
              direction="row"
              spacing={0.75}
              sx={{ alignItems: "center", mb: 0.5 }}
            >
              <Box
                sx={{
                  width: 8,
                  height: 8,
                  borderRadius: "2px",
                  bgcolor: item.color,
                  flexShrink: 0,
                }}
              />
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ fontWeight: 600 }}
              >
                {item.label}
              </Typography>
            </Stack>
            <Typography
              variant="h5"
              data-swarm-block=""
              sx={{
                fontWeight: 800,
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.2,
              }}
            >
              {item.value}
            </Typography>
          </Paper>
        ))}
      </Box>
    </Box>
  );
}
