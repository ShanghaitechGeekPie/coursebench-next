/** Teacher reference inside a CourseGroup */
export interface GroupTeacher {
  id: number;
  name: string;
}

/** Structured textbook or reference book from ELRC */
export interface CourseBook {
  title: string;
  author: string | null;
  translator: string | null;
  publisher: string | null;
  publication_date: string | null;
  isbn: string | null;
  edition: string | null;
}

/** Teacher snapshot inside a CourseSection */
export interface SectionTeacher {
  uni_id: number | null;
  name: string;
  is_ta: boolean;
}

/** Per-section Blackboard / EYun platform link */
export interface SectionPlatformLink {
  platform: "Blackboard" | "EYun";
  course_id: string | null;
  course_name: string | null;
  url: string;
  allow_guest: boolean | null;
  available: boolean;
  status: string | null;
  created_at: string | null;
}

/** Precise timetable slot captured from ELRC timetable_list */
export interface SectionScheduleSlot {
  day_of_week: number;
  slot_start: number | null;
  slot_stop: number | null;
  start_time: string;
  end_time: string;
  weeks: number[];
  area_id: number | null;
  area_code: string | null;
  area_name: string | null;
  building_name: string | null;
  teachers: { uni_id: number | null; name: string }[];
}

/** Extended 1:1 ELRC profile & syllabus for a Course */
export interface CourseProfile {
  course_kind: string | null;
  name_en: string | null;
  category: string | null;
  category_code: string | null;
  class_hour: number | null;
  syllabus_id: string | null;
  syllabus_semester: string | null;
  description: string | null;
  description_en: string | null;
  teaching_objectives: string | null;
  teaching_objectives_en: string | null;
  teaching_methods: string | null;
  teaching_methods_en: string | null;
  content_schedule_html: string | null;
  content_schedule_en_html: string | null;
  assessment_criteria: string | null;
  assessment_criteria_en: string | null;
  academic_integrity: string | null;
  academic_integrity_en: string | null;
  other_information: string | null;
  other_information_en: string | null;
  textbooks: CourseBook[];
  reference_books: CourseBook[];
  elrc_synced_at: string | null;
}

/** Per-semester offering section of a Course */
export interface CourseSection {
  id: number;
  course_group_id: number | null;
  code: string;
  serial_number: string;
  semester: string;
  comment_semester: number | null;
  course_kind: string | null;
  institute: string | null;
  student_count: number | null;
  elrc_hits: number | null;
  elrc_content_id: string | null;
  elrc_cover: string | null;
  syllabus_id: string | null;
  area_code: string | null;
  area_name: string | null;
  classrooms: string[];
  teachers: SectionTeacher[];
  platform_links: SectionPlatformLink[];
  schedules: SectionScheduleSlot[];
  synced_at: string | null;
}

/** Course group (teacher-section) from /v1/course/:id */
export interface CourseGroup {
  id: number;
  code: string;
  score: number[]; // [quality, workload, difficulty, distribution]
  comment_num: number;
  teachers: GroupTeacher[];
}

/** Course item from /v1/course/all and teacher courses */
export interface Course {
  id: number;
  name: string;
  name_en?: string | null;
  category?: string | null;
  class_hour?: number | null;
  latest_semester?: string | null;
  semesters?: string[];
  teachers?: string[];
  code: string;
  institute: string;
  credit: number;
  score: number[]; // [quality, workload, difficulty, distribution] — averaged
  comment_num: number;
  /** ISO 8601 time the course was first imported into the database */
  created_at: string;
}

/** Course detail from /v1/course/:id */
export interface CourseDetail extends Course {
  groups: CourseGroup[];
  profile?: CourseProfile | null;
  sections?: CourseSection[];
}
