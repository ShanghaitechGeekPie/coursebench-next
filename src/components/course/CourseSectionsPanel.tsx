"use client";

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Divider from "@mui/material/Divider";
import Accordion from "@mui/material/Accordion";
import AccordionSummary from "@mui/material/AccordionSummary";
import AccordionDetails from "@mui/material/AccordionDetails";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Link from "@mui/material/Link";
import Button from "@mui/material/Button";
import Alert from "@mui/material/Alert";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import type { CourseSection, SectionScheduleSlot } from "@/types";

const WEEKDAY_LABELS = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function formatWeekRanges(weeks: number[]): string {
  if (!weeks || weeks.length === 0) return "";
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return `${ranges.join(", ")}周`;
}

function formatSemesterLabel(sem: string): string {
  const parts = sem.split("-");
  if (parts.length !== 3) return sem;
  const termMap: Record<string, string> = { "1": "秋", "2": "春", "3": "暑" };
  return `${parts[0]}-${parts[1]} ${termMap[parts[2]] ?? parts[2]}`;
}

function normalizePlatformUrl(url: string): string {
  return url.replace(
    /^https:\/\/elearning\.shanghaitech\.edu\.cn\//,
    "https://elearning.shanghaitech.edu.cn:8443/",
  );
}

function ScheduleTable({ schedules }: { schedules: SectionScheduleSlot[] }) {
  if (schedules.length === 0) return null;
  return (
    <Box sx={{ mt: 1.5, overflowX: "auto" }}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>星期</TableCell>
            <TableCell>节次与时间</TableCell>
            <TableCell>周次</TableCell>
            <TableCell>授课教室</TableCell>
            <TableCell>授课教师</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {schedules.map((slot, idx) => {
            const slotLabel =
              slot.slot_start && slot.slot_stop
                ? `第${slot.slot_start}-${slot.slot_stop}节`
                : "";
            const timeLabel = `${slot.start_time}–${slot.end_time}`;
            const teacherStr = slot.teachers.map((t) => t.name).join("、");
            return (
              <TableRow key={`${slot.day_of_week}-${slot.slot_start}-${slot.area_id}-${idx}`}>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {WEEKDAY_LABELS[slot.day_of_week] || `周${slot.day_of_week}`}
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {slotLabel ? `${slotLabel} (${timeLabel})` : timeLabel}
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {formatWeekRanges(slot.weeks)}
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>
                  {slot.area_name || slot.area_code || "-"}
                </TableCell>
                <TableCell>{teacherStr || "-"}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Box>
  );
}

interface CourseSectionsPanelProps {
  sections: CourseSection[];
  onSelectGroup?: (groupId: number) => void;
}

export default function CourseSectionsPanel({
  sections,
  onSelectGroup,
}: CourseSectionsPanelProps) {
  const groupedBySemester = useMemo(() => {
    const map = new Map<string, CourseSection[]>();
    for (const s of sections) {
      const list = map.get(s.semester) ?? [];
      list.push(s);
      map.set(s.semester, list);
    }
    return [...map.entries()];
  }, [sections]);

  const [expandedSemesters, setExpandedSemesters] = useState<string[]>(() =>
    groupedBySemester.slice(0, 2).map(([sem]) => sem),
  );

  const hasAnyPlatformLinks = sections.some((s) => s.platform_links.length > 0);

  const toggleSemester = (sem: string) => {
    setExpandedSemesters((prev) =>
      prev.includes(sem) ? prev.filter((x) => x !== sem) : [...prev, sem],
    );
  };

  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 1,
          mb: 1.5,
        }}
      >
        <Typography variant="caption" color="text.secondary">
          数据来源：学校公开教务/ELRC 目录，共 {groupedBySemester.length} 个学期 ·{" "}
          {sections.length} 个教学班
        </Typography>
      </Box>

      {hasAnyPlatformLinks && (
        <Alert severity="info" variant="outlined" sx={{ mb: 2, py: 0.25 }}>
          各学期 Blackboard / E云课堂 链接均为对应学期独立页面，需使用校内账号登录后访问。
        </Alert>
      )}

      {groupedBySemester.map(([semester, semSections]) => {
        const isExpanded = expandedSemesters.includes(semester);
        const totalStudents = semSections.reduce(
          (sum, s) => sum + (s.student_count ?? 0),
          0,
        );
        const hasTimetable = semSections.some((s) => s.schedules.length > 0);

        return (
          <Accordion
            key={semester}
            variant="outlined"
            disableGutters
            expanded={isExpanded}
            onChange={() => toggleSemester(semester)}
            sx={{
              mb: 1.5,
              borderRadius: "8px !important",
              "&:before": { display: "none" },
              overflow: "hidden",
            }}
          >
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Stack
                direction="row"
                spacing={1}
                sx={{ alignItems: "center", flexWrap: "wrap" }}
                useFlexGap
              >
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                  {formatSemesterLabel(semester)}
                </Typography>
                <Chip size="small" label={`${semSections.length} 个班`} />
                {totalStudents > 0 && (
                  <Chip size="small" variant="outlined" label={`授课人数 ${totalStudents}`} />
                )}
                {hasTimetable && (
                  <Chip size="small" color="primary" variant="outlined" label="含完整课表" />
                )}
              </Stack>
            </AccordionSummary>

            <AccordionDetails>
              <Stack spacing={2} divider={<Divider flexItem />}>
                {semSections.map((sec) => {
                  const formalTeachers = sec.teachers.filter((t) => !t.is_ta);
                  const hasTa = sec.teachers.some((t) => t.is_ta);
                  return (
                    <Box key={sec.id}>
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ alignItems: "center", flexWrap: "wrap", mb: 1 }}
                        useFlexGap
                      >
                        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                          {sec.serial_number}
                        </Typography>
                        {sec.student_count !== null && (
                          <Chip
                            size="small"
                            variant="outlined"
                            label={`授课人数：${sec.student_count}`}
                          />
                        )}
                        {sec.course_group_id && onSelectGroup && (
                          <Button
                            size="small"
                            variant="text"
                            onClick={() => onSelectGroup(sec.course_group_id!)}
                            sx={{ py: 0, minHeight: 24 }}
                          >
                            只看该授课组评价
                          </Button>
                        )}
                      </Stack>

                      {formalTeachers.length > 0 && (
                        <Box sx={{ mb: 0.75 }}>
                          <Typography variant="caption" color="text.secondary" sx={{ mr: 1 }}>
                            授课教师：
                          </Typography>
                          <Typography variant="body2" component="span">
                            {formalTeachers.map((t) => t.name).join("、")}
                            {hasTa ? "（含课程助教）" : ""}
                          </Typography>
                        </Box>
                      )}

                      {sec.classrooms.length > 0 && (
                        <Box sx={{ mb: 0.75 }}>
                          <Typography variant="caption" color="text.secondary" sx={{ mr: 1 }}>
                            授课教室：
                          </Typography>
                          <Typography variant="body2" component="span">
                            {sec.classrooms.join("、")}
                          </Typography>
                        </Box>
                      )}

                      {sec.platform_links.length > 0 && (
                        <Stack
                          direction="row"
                          spacing={1}
                          sx={{ mt: 1, flexWrap: "wrap", alignItems: "center" }}
                          useFlexGap
                        >
                          <Typography variant="caption" color="text.secondary">
                            课程平台：
                          </Typography>
                          {sec.platform_links.map((link, idx) => {
                            const labelParts = [
                              link.platform === "EYun" ? "E云课堂" : "Blackboard",
                              link.status || null,
                              link.allow_guest ? "支持访客" : null,
                            ].filter(Boolean);
                            return (
                              <Chip
                                key={`${link.platform}-${idx}`}
                                component={Link}
                                href={normalizePlatformUrl(link.url)}
                                target="_blank"
                                rel="noopener noreferrer"
                                clickable
                                size="small"
                                variant="outlined"
                                icon={<OpenInNewIcon sx={{ fontSize: 14 }} />}
                                label={labelParts.join(" · ")}
                                sx={{ textDecoration: "none" }}
                              />
                            );
                          })}
                        </Stack>
                      )}

                      <ScheduleTable schedules={sec.schedules} />
                    </Box>
                  );
                })}
              </Stack>
            </AccordionDetails>
          </Accordion>
        );
      })}
    </Box>
  );
}
