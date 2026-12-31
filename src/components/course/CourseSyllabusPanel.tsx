"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Accordion from "@mui/material/Accordion";
import AccordionSummary from "@mui/material/AccordionSummary";
import AccordionDetails from "@mui/material/AccordionDetails";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import type { CourseBook, CourseProfile } from "@/types";
import MarkdownRenderer from "@/components/mdx/MarkdownRenderer";

interface CourseSyllabusPanelProps {
  profile: CourseProfile;
}

function pickLang(
  lang: "zh" | "en",
  zh: string | null | undefined,
  en: string | null | undefined,
): string | null {
  return lang === "en" ? en || zh || null : zh || en || null;
}

function BookList({ title, books }: { title: string; books: CourseBook[] }) {
  if (books.length === 0) return null;
  return (
    <Box sx={{ mt: 2 }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
        {title}
      </Typography>
      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
        {books.map((book, idx) => {
          const meta = [
            book.author,
            book.translator ? `译: ${book.translator}` : null,
            book.publisher,
            book.edition,
            book.publication_date,
            book.isbn ? `ISBN: ${book.isbn}` : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <Box component="li" key={`${book.title}-${idx}`} sx={{ mb: 0.75 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {book.title}
              </Typography>
              {meta && (
                <Typography variant="caption" color="text.secondary">
                  {meta}
                </Typography>
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

export default function CourseSyllabusPanel({ profile }: CourseSyllabusPanelProps) {
  const hasZh = Boolean(
    profile.description ||
      profile.teaching_objectives ||
      profile.teaching_methods ||
      profile.assessment_criteria ||
      profile.content_schedule_html,
  );
  const hasEn = Boolean(
    profile.description_en ||
      profile.teaching_objectives_en ||
      profile.teaching_methods_en ||
      profile.assessment_criteria_en ||
      profile.content_schedule_en_html,
  );

  const [lang, setLang] = useState<"zh" | "en">(hasZh ? "zh" : "en");

  const description = pickLang(lang, profile.description, profile.description_en);
  const assessment = pickLang(lang, profile.assessment_criteria, profile.assessment_criteria_en);
  const objectives = pickLang(lang, profile.teaching_objectives, profile.teaching_objectives_en);
  const methods = pickLang(lang, profile.teaching_methods, profile.teaching_methods_en);
  const scheduleHtml = pickLang(lang, profile.content_schedule_html, profile.content_schedule_en_html);
  const integrity = pickLang(lang, profile.academic_integrity, profile.academic_integrity_en);
  const otherInfo = pickLang(lang, profile.other_information, profile.other_information_en);

  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 1,
          mb: 2,
        }}
      >
        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          {profile.syllabus_semester && (
            <Chip
              size="small"
              variant="outlined"
              label={`大纲来源：${profile.syllabus_semester}`}
            />
          )}
          {profile.course_kind && (
            <Chip
              size="small"
              variant="outlined"
              label={profile.course_kind === "yjs" ? "研究生课程" : "本科生课程"}
            />
          )}
          <Typography variant="caption" color="text.secondary">
            数据来源：学校公开教务/ELRC 目录
          </Typography>
        </Box>
        {hasZh && hasEn && (
          <ToggleButtonGroup
            size="small"
            exclusive
            value={lang}
            onChange={(_, v) => v && setLang(v)}
          >
            <ToggleButton value="zh">中文</ToggleButton>
            <ToggleButton value="en">EN</ToggleButton>
          </ToggleButtonGroup>
        )}
      </Box>

      {description && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
            课程简介
          </Typography>
          <Typography variant="body2" sx={{ whiteSpace: "pre-line", lineHeight: 1.75 }}>
            {description}
          </Typography>
        </Box>
      )}

      {assessment && (
        <Box
          sx={{
            mb: 2,
            p: 1.5,
            borderRadius: 1,
            bgcolor: "action.hover",
            borderLeft: 3,
            borderColor: "primary.main",
          }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
            考核方式
          </Typography>
          <Typography variant="body2" sx={{ whiteSpace: "pre-line", lineHeight: 1.75 }}>
            {assessment}
          </Typography>
        </Box>
      )}

      {objectives && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
            教学目标
          </Typography>
          <Typography variant="body2" sx={{ whiteSpace: "pre-line", lineHeight: 1.75 }}>
            {objectives}
          </Typography>
        </Box>
      )}

      {methods && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
            教学方式
          </Typography>
          <Typography variant="body2" sx={{ whiteSpace: "pre-line", lineHeight: 1.75 }}>
            {methods}
          </Typography>
        </Box>
      )}

      {scheduleHtml && (
        <Accordion
          variant="outlined"
          disableGutters
          sx={{
            mb: 1.5,
            borderRadius: "8px !important",
            "&:before": { display: "none" },
            overflow: "hidden",
          }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              教学内容与进度安排
            </Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Box
              sx={(theme) => ({
                overflowX: "auto",
                color: "text.primary",
                "& table": {
                  width: "100%",
                  borderCollapse: "collapse",
                  fontSize: "0.875rem",
                  color: theme.palette.text.primary,
                  backgroundColor: theme.palette.background.paper,
                },
                "& th, & td": {
                  border: `1px solid ${theme.palette.divider}`,
                  padding: theme.spacing(1, 1.25),
                  verticalAlign: "top",
                  color: theme.palette.text.primary,
                },
                "& th": {
                  backgroundColor: theme.palette.action.hover,
                  fontWeight: 700,
                },
                "& tr:nth-of-type(even) > td": {
                  backgroundColor:
                    theme.palette.mode === "dark"
                      ? "rgba(255, 255, 255, 0.03)"
                      : "rgba(0, 0, 0, 0.02)",
                },
                "& td p, & th p": {
                  margin: 0,
                  lineHeight: 1.6,
                },
                "& td > table": {
                  margin: 0,
                },
              })}
            >
              <MarkdownRenderer content={scheduleHtml} className="syllabus-schedule" />
            </Box>
          </AccordionDetails>
        </Accordion>
      )}

      {(profile.textbooks.length > 0 || profile.reference_books.length > 0) && (
        <>
          <Divider sx={{ my: 2 }} />
          <BookList title="推荐教材" books={profile.textbooks} />
          <BookList title="参考书目" books={profile.reference_books} />
        </>
      )}

      {(integrity || otherInfo) && (
        <Accordion
          variant="outlined"
          disableGutters
          sx={{
            mt: 2,
            borderRadius: "8px !important",
            "&:before": { display: "none" },
            overflow: "hidden",
          }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              学术诚信及其他说明
            </Typography>
          </AccordionSummary>
          <AccordionDetails>
            {otherInfo && (
              <Typography variant="body2" sx={{ whiteSpace: "pre-line", mb: integrity ? 1.5 : 0 }}>
                {otherInfo}
              </Typography>
            )}
            {integrity && (
              <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "pre-line" }}>
                {integrity}
              </Typography>
            )}
          </AccordionDetails>
        </Accordion>
      )}
    </Box>
  );
}
