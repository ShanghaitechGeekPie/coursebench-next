-- Incremental, idempotent, zero-downtime migration for ELRC course enrichment.
-- Safe to apply directly to existing GORM-created PostgreSQL databases.

-- 1. Lightweight nullable columns on existing `courses` table (for list search/filter)
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS name_en text,
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS class_hour bigint,
  ADD COLUMN IF NOT EXISTS latest_semester text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_courses_code_active
  ON public.courses (code)
  WHERE deleted_at IS NULL;

-- 2. 1:1 ELRC profile, syllabus & books table
CREATE TABLE IF NOT EXISTS public.course_profiles (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  deleted_at timestamptz,
  course_id bigint NOT NULL,
  course_kind text,
  name_en text,
  category text,
  category_code text,
  class_hour bigint,
  syllabus_id text,
  syllabus_semester text,
  description text,
  description_en text,
  teaching_objectives text,
  teaching_objectives_en text,
  teaching_methods text,
  teaching_methods_en text,
  content_schedule_html text,
  content_schedule_en_html text,
  assessment_criteria text,
  assessment_criteria_en text,
  academic_integrity text,
  academic_integrity_en text,
  other_information text,
  other_information_en text,
  textbooks jsonb NOT NULL DEFAULT '[]'::jsonb,
  reference_books jsonb NOT NULL DEFAULT '[]'::jsonb,
  elrc_synced_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_course_profiles_course_id
  ON public.course_profiles (course_id);

-- 3. 1:N per-semester offerings, per-year Blackboard/EYun links, and captured timetables
CREATE TABLE IF NOT EXISTS public.course_sections (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  deleted_at timestamptz,
  course_id bigint NOT NULL,
  course_group_id bigint,
  code text NOT NULL,
  serial_number text NOT NULL,
  semester text NOT NULL,
  comment_semester bigint,
  course_kind text,
  institute text,
  student_count bigint,
  elrc_hits bigint,
  elrc_content_id text,
  elrc_cover text,
  syllabus_id text,
  area_code text,
  area_name text,
  classrooms jsonb NOT NULL DEFAULT '[]'::jsonb,
  teachers jsonb NOT NULL DEFAULT '[]'::jsonb,
  platform_links jsonb NOT NULL DEFAULT '[]'::jsonb,
  schedules jsonb NOT NULL DEFAULT '[]'::jsonb,
  synced_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_course_sections_semester_serial
  ON public.course_sections (semester, serial_number);

CREATE INDEX IF NOT EXISTS idx_course_sections_course_id
  ON public.course_sections (course_id);

CREATE INDEX IF NOT EXISTS idx_course_sections_semester
  ON public.course_sections (semester);

CREATE INDEX IF NOT EXISTS idx_course_sections_course_group_id
  ON public.course_sections (course_group_id);

-- 4. Static campus/building/classroom dictionary from ELRC area_tree
CREATE TABLE IF NOT EXISTS public.elrc_areas (
  area_id bigint PRIMARY KEY,
  code text,
  name text NOT NULL,
  fullname text,
  type text,
  parent_id bigint,
  updated_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_elrc_areas_code
  ON public.elrc_areas (code);
