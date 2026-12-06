import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { getAllCourses } from "@/server/db/queries";
import type { Course } from "@/types";
import CoursesClient from "./CoursesClient";

export const metadata: Metadata = {
  title: "搜索课程 - CourseBench",
  description: "搜索、筛选和排序上海科技大学全部课程评价。",
};

export default async function CoursesPage() {
  await connection();
  const courses = await getAllCourses();

  return (
    <Suspense fallback={null}>
      <CoursesClient initialCourses={courses as Course[]} />
    </Suspense>
  );
}
