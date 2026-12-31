"use client";

import { useState } from "react";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Tabs from "@mui/material/Tabs";
import Tab from "@mui/material/Tab";
import Box from "@mui/material/Box";
import type { CourseDetail } from "@/types";
import CourseSyllabusPanel from "./CourseSyllabusPanel";
import CourseSectionsPanel from "./CourseSectionsPanel";

interface CourseEnrichmentSectionProps {
  course: CourseDetail;
  onSelectGroup?: (groupId: number) => void;
}

export default function CourseEnrichmentSection({
  course,
  onSelectGroup,
}: CourseEnrichmentSectionProps) {
  const profile = course.profile ?? null;
  const sections = course.sections ?? [];

  const hasProfile = Boolean(
    profile &&
      (profile.description ||
        profile.description_en ||
        profile.teaching_objectives ||
        profile.teaching_objectives_en ||
        profile.teaching_methods ||
        profile.teaching_methods_en ||
        profile.assessment_criteria ||
        profile.assessment_criteria_en ||
        profile.content_schedule_html ||
        profile.content_schedule_en_html ||
        profile.textbooks.length > 0 ||
        profile.reference_books.length > 0),
  );
  const hasSections = sections.length > 0;

  const [tab, setTab] = useState<number>(hasProfile ? 0 : 1);

  if (!hasProfile && !hasSections) return null;

  const activeTab =
    tab === 0 && !hasProfile ? 1 : tab === 1 && !hasSections ? 0 : tab;

  return (
    <Card sx={{ width: "100%" }}>
      <Box sx={{ borderBottom: 1, borderColor: "divider", px: 2 }}>
        <Tabs value={activeTab} onChange={(_, v) => setTab(v)}>
          {hasProfile && <Tab value={0} label="课程大纲与教材" />}
          {hasSections && (
            <Tab value={1} label={`历年开班与课表 (${sections.length})`} />
          )}
        </Tabs>
      </Box>
      <CardContent>
        {activeTab === 0 && profile && <CourseSyllabusPanel profile={profile} />}
        {activeTab === 1 && hasSections && (
          <CourseSectionsPanel sections={sections} onSelectGroup={onSelectGroup} />
        )}
      </CardContent>
    </Card>
  );
}
