/**
 * Shared ELRC public API client, cleaning/normalization helpers,
 * timetable scanner, and idempotent DB upsert helpers.
 */

export const ELRC_BASE = "https://elrc.shanghaitech.edu.cn";
export const TEACHER_OTHER_ID = 100000001;
export const TEACHER_ASSISTANT_ID = 1069;
export const STUDENT_UNI_ID_MIN = 2000000000;
export const STUDENT_UNI_ID_MAX = 2099999999;

const TERM_MAP = { "1": "秋季", "2": "春季", "3": "夏季" };

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ── Semester helpers ──

export function parseSemester(arg) {
  const parts = String(arg || "").trim().split("-");
  if (parts.length !== 3) {
    throw new Error(`Invalid semester format "${arg}", expect e.g. 2026-2027-1`);
  }
  const startYear = Number(parts[0]);
  const endYear = Number(parts[1]);
  const termNum = parts[2];
  const termName = TERM_MAP[termNum];
  if (!Number.isInteger(startYear) || !Number.isInteger(endYear) || !termName) {
    throw new Error(`Invalid semester "${arg}"`);
  }
  return {
    key: `${startYear}-${endYear}-${termNum}`,
    year: `${startYear}-${endYear}`,
    startYear,
    endYear,
    termNum,
    termName,
    fullLabel: `${startYear}-${endYear}学年${termName}`,
  };
}

export function compareSemester(a, b) {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const pa = String(a).split("-").map(Number);
  const pb = String(b).split("-").map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function parseSemesterToCommentCode(sem) {
  const m = String(sem || "").match(/^(\d{4})-(\d{4})-([123])$/);
  if (!m) return null;
  const startYr = Number(m[1]);
  const endYr = Number(m[2]);
  const term = Number(m[3]);
  const calYr = term === 1 ? startYr : endYr;
  return calYr * 100 + term;
}

// ── Text & HTML cleaning helpers ──

export function decodeHtmlEntities(str) {
  if (!str) return "";
  let s = String(str);
  // 2 passes to handle double-encoded entities like "O&amp;#39;Reilly"
  for (let i = 0; i < 2; i++) {
    s = s
      .replace(/&amp;/g, "&")
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&nbsp;/g, " ");
  }
  return s;
}

export function cleanPlainText(raw) {
  if (raw === null || raw === undefined) return null;
  const s = decodeHtmlEntities(String(raw))
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();
  if (!s || /^(-|无|暂无|n\/a|none|null)$/i.test(s)) return null;
  return s;
}

export function cleanRichHtml(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  // Strip tags & whitespace to filter empty editor artifacts like "<p><br></p>" or empty WordSection1
  const textOnly = decodeHtmlEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, "").trim();
  if (!textOnly) return null;
  return s;
}

export function normalizeSerialNumber(serial) {
  if (!serial) return "";
  // Fixes dirty historical serial numbers like "SI100B .01" -> "SI100B.01"
  return String(serial).trim().replace(/\s+/g, "");
}

export function normalizeArea(areaCode, areaName) {
  const code = cleanPlainText(areaCode);
  const name = cleanPlainText(areaName);
  // Filter placeholder room codes like "NULL1"
  if (code && /^null\d*$/i.test(code)) {
    return { area_code: null, area_name: null };
  }
  return { area_code: code, area_name: name };
}

export function isStudentUniId(uniId) {
  return Number.isFinite(uniId) && uniId >= STUDENT_UNI_ID_MIN && uniId <= STUDENT_UNI_ID_MAX;
}

// ── Teacher classification (student TA filtering) ──

/**
 * Splits a section's raw teacher arrays into:
 * - sectionTeachers: full snapshot for `course_sections.teachers` (with `is_ta` flag)
 * - formalTeachers: non-student teachers used for `course_groups`
 * - useAssistantFallback: true ONLY when there are no formal teachers and >=1 student TA
 * - useOtherFallback: true when no teachers at all
 */
export function classifySectionTeachers(teacherUniIds = [], teacherNames = []) {
  const sectionTeachers = [];
  const formalTeachers = [];
  const seenFormal = new Set();
  let hasStudentTa = false;

  const len = Math.max(teacherUniIds.length, teacherNames.length);
  for (let i = 0; i < len; i++) {
    const rawId = teacherUniIds[i];
    const parsedId = rawId !== undefined && rawId !== null && rawId !== "" ? parseInt(rawId, 10) : NaN;
    const uniId = Number.isFinite(parsedId) ? parsedId : null;
    const name = cleanPlainText(teacherNames[i]) || "";
    const isTa = uniId !== null && isStudentUniId(uniId);

    if (uniId === null && !name) continue;
    sectionTeachers.push({ uni_id: uniId, name, is_ta: isTa });

    if (isTa) {
      hasStudentTa = true;
    } else {
      const dedupKey = uniId !== null ? `id:${uniId}` : `name:${name}`;
      if (!seenFormal.has(dedupKey)) {
        seenFormal.add(dedupKey);
        formalTeachers.push({ uni_id: uniId, name });
      }
    }
  }

  return {
    sectionTeachers,
    formalTeachers,
    hasStudentTa,
    useAssistantFallback: formalTeachers.length === 0 && hasStudentTa,
    useOtherFallback: formalTeachers.length === 0 && !hasStudentTa,
  };
}

// ── Books & platform links normalization ──

export function normalizeBooks(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return [];
  const seen = new Set();
  const out = [];
  for (const b of arr) {
    const title = cleanPlainText(b?.booktitle);
    if (!title) continue;
    const book = {
      title,
      author: cleanPlainText(b.author),
      translator: cleanPlainText(b.translator),
      publisher: cleanPlainText(b.publisher),
      publication_date: cleanPlainText(b.publicationdate),
      isbn: cleanPlainText(b.isbn),
      edition: cleanPlainText(b.edition),
    };
    const key = `${book.title}|${book.author || ""}|${book.isbn || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(book);
  }
  return out;
}

function matchesBlackboardSemester(entry, semInfo) {
  const expectedCompact = `${semInfo.year}${semInfo.termNum}`; // e.g. "2026-20271"
  const cid = String(entry?.course_id || "");
  if (cid.endsWith(`-${expectedCompact}`) || cid.includes(expectedCompact)) return true;
  const ay = String(entry?.academic_year || entry?.term || "");
  if (ay.includes(semInfo.year) && ay.includes(semInfo.termName)) return true;
  // If entry carries no semester metadata at all, don't drop it
  return !cid && !ay;
}

function matchesBlackboardSection(entry, formalUniIds, formalNames) {
  const cid = String(entry?.course_id || "");
  for (const uid of formalUniIds) {
    if (cid.includes(`-${uid}-`)) return true;
  }
  const teaStr = String(entry?.course_tea || "");
  if (teaStr) {
    const parts = teaStr.split(/[,，、;；]/).map((s) => s.trim()).filter(Boolean);
    for (const nm of formalNames) {
      if (nm && parts.includes(nm)) return true;
    }
  }
  return false;
}

/**
 * Extracts per-semester, per-section Blackboard & EYun links from `extend_message`,
 * filtering out adjacent-semester and sibling-section duplicates returned by ELRC.
 */
export function normalizePlatformLinks(
  extendMessage,
  { semester, serialNumber, formalTeachers = [] } = {},
) {
  if (!extendMessage) return [];
  const semInfo = semester ? parseSemester(semester) : null;
  const normSerial = normalizeSerialNumber(serialNumber);
  const formalUniIds = formalTeachers.map((t) => t.uni_id).filter((id) => id !== null);
  const formalNames = formalTeachers.map((t) => t.name).filter(Boolean);

  const links = [];
  const seenUrls = new Set();

  // 1. Blackboard
  const bbRaw = Array.isArray(extendMessage.CourseDocking_instance?.course)
    ? extendMessage.CourseDocking_instance.course.filter((c) => c?.course_url)
    : [];
  const bbSem = semInfo ? bbRaw.filter((c) => matchesBlackboardSemester(c, semInfo)) : bbRaw;
  const bbMatched = formalUniIds.length > 0 || formalNames.length > 0
    ? bbSem.filter((c) => matchesBlackboardSection(c, formalUniIds, formalNames))
    : bbSem;
  const bbFinal = bbMatched.length > 0 ? bbMatched : bbSem;

  for (const c of bbFinal) {
    const url = c.course_url.startsWith("http")
      ? c.course_url.replace(
          /^https:\/\/elearning\.shanghaitech\.edu\.cn\//,
          "https://elearning.shanghaitech.edu.cn:8443/",
        )
      : `https://elearning.shanghaitech.edu.cn:8443${c.course_url}`;
    const key = `Blackboard|${url}`;
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    links.push({
      platform: "Blackboard",
      course_id: cleanPlainText(c.course_id),
      course_name: cleanPlainText(c.course_name),
      url,
      allow_guest: c.allow_guest === "Y" ? true : c.allow_guest === "N" ? false : null,
      available: c.available === "Y",
      status: null,
      created_at: cleanPlainText(c.course_create_date),
    });
  }

  // 2. EYun
  const eyunRaw = Array.isArray(extendMessage.eyun_course?.course)
    ? extendMessage.eyun_course.course.filter((c) => c?.course_url)
    : [];
  const eyunSem = semInfo
    ? eyunRaw.filter(
        (c) =>
          (!c.academic_year || c.academic_year === semInfo.year) &&
          (!c.term || String(c.term) === String(semInfo.termNum)),
      )
    : eyunRaw;

  let eyunFinal = eyunSem;
  if (normSerial && eyunSem.length > 1) {
    const exactSerial = eyunSem.filter((c) => {
      const normalizedName = String(c.course_name || "").replace(/\s+/g, "");
      return normalizedName.endsWith(`-${normSerial}`) || normalizedName.includes(`-${normSerial}-`);
    });
    if (exactSerial.length > 0) {
      eyunFinal = exactSerial;
    } else if (formalNames.length > 0) {
      const byTeacher = eyunSem.filter((c) => {
        const parts = String(c.course_tea || "").split(/[,，、;；]/).map((s) => s.trim()).filter(Boolean);
        return formalNames.some((nm) => parts.includes(nm));
      });
      if (byTeacher.length > 0) eyunFinal = byTeacher;
    }
  }

  for (const c of eyunFinal) {
    const key = `EYun|${c.course_url}`;
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    links.push({
      platform: "EYun",
      course_id: null,
      course_name: cleanPlainText(c.course_name),
      url: c.course_url,
      allow_guest: null,
      available: c.available === "Y",
      status: cleanPlainText(c.status),
      created_at: null,
    });
  }

  return links;
}

// ── Course detail & atomic syllabus extraction ──

export function normalizeCourseDetail(extendMessage, kind) {
  if (!extendMessage) return null;

  const kcxx = kind === "yjs"
    ? extendMessage.JwPkKcxxYjs_instance
    : extendMessage.JwPkKcxxBk_instance;
  const activity = kind === "yjs"
    ? extendMessage.KczxCourseActivityYjs_instance
    : extendMessage.KczxCourseActivityBk_instance;
  const jxdg = extendMessage.jxdg_instance || null;
  const cksm = kind === "yjs" ? extendMessage.JwPkCksmYjs_instance : extendMessage.JwPkCksmBk_instance;
  const tjjc = kind === "yjs" ? extendMessage.JwPkTjjcYjs_instance : extendMessage.JwPkTjjcBk_instance;

  if (!kcxx && !activity && !jxdg) return null;

  const creditValue = parseFloat(kcxx?.credits ?? "");
  const credit = Number.isFinite(creditValue) ? Math.round(creditValue) : null;
  const classHourValue = parseInt(kcxx?.class_hour ?? "", 10);
  const class_hour = Number.isFinite(classHourValue) ? classHourValue : null;
  const institute = cleanPlainText(activity?.college_name);
  const area = normalizeArea(activity?.area, activity?.area_name);

  const syllabus = jxdg
    ? {
        syllabus_id: cleanPlainText(jxdg.syllabus_id),
        description: cleanPlainText(jxdg.course_description),
        description_en: cleanPlainText(jxdg.course_description_en),
        teaching_objectives: cleanPlainText(jxdg.teaching_objectives),
        teaching_objectives_en: cleanPlainText(jxdg.teaching_objectives_en),
        teaching_methods: cleanPlainText(jxdg.teaching_methods),
        teaching_methods_en: cleanPlainText(jxdg.teaching_methods_en),
        content_schedule_html: cleanRichHtml(jxdg.course_content_schedule),
        content_schedule_en_html: cleanRichHtml(jxdg.course_content_schedule_en),
        assessment_criteria: cleanPlainText(jxdg.assessment_criteria),
        assessment_criteria_en: cleanPlainText(jxdg.assessment_criteria_en),
        academic_integrity: cleanPlainText(jxdg.academic_integrity),
        academic_integrity_en: cleanPlainText(jxdg.academic_integrity_en),
        other_information: cleanPlainText(jxdg.other_information),
        other_information_en: cleanPlainText(jxdg.other_information_en),
      }
    : null;

  return {
    kind,
    credit,
    institute,
    name_en: cleanPlainText(kcxx?.course_en_name),
    category: cleanPlainText(kcxx?.course_category),
    category_code: cleanPlainText(kcxx?.course_category_code),
    class_hour,
    area_code: area.area_code,
    area_name: area.area_name,
    syllabus,
    textbooks: normalizeBooks(tjjc),
    reference_books: normalizeBooks(cksm),
    extendMessage,
  };
}

export function hasSubstantiveSyllabus(syllabus) {
  if (!syllabus) return false;
  return Boolean(
    syllabus.description ||
    syllabus.description_en ||
    syllabus.teaching_objectives ||
    syllabus.teaching_objectives_en ||
    syllabus.teaching_methods ||
    syllabus.teaching_methods_en ||
    syllabus.content_schedule_html ||
    syllabus.content_schedule_en_html ||
    syllabus.assessment_criteria ||
    syllabus.assessment_criteria_en ||
    syllabus.other_information ||
    syllabus.other_information_en,
  );
}

/**
 * Selects a single coherent `course_profiles` payload from 1..N `{ semester, detail }`
 * records for the same course.
 *
 * Rule: NEVER stitch Chinese fields from a new semester with English fields from an
 * outdated semester. The latest semester with substantive syllabus content wins atomically.
 */
export function buildCourseProfileFromHistory(entries) {
  const sorted = entries
    .filter((e) => e?.detail)
    .slice()
    .sort((a, b) => compareSemester(a.semester, b.semester));

  if (sorted.length === 0) return null;

  let course_kind = null;
  let name_en = null;
  let category = null;
  let category_code = null;
  let class_hour = null;
  let credit = null;
  let institute = null;

  for (const { detail } of sorted) {
    if (detail.kind) course_kind = detail.kind;
    if (detail.name_en) name_en = detail.name_en;
    if (detail.category) category = detail.category;
    if (detail.category_code) category_code = detail.category_code;
    if (detail.class_hour !== null) class_hour = detail.class_hour;
    if (detail.credit !== null) credit = detail.credit;
    if (detail.institute) institute = detail.institute;
  }

  // Pick latest atomic syllabus
  let chosenSyllabusEntry = null;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (hasSubstantiveSyllabus(sorted[i].detail.syllabus)) {
      chosenSyllabusEntry = sorted[i];
      break;
    }
  }
  // Fallback: if none had substantive text, still retain latest syllabus_id / academic_integrity if present
  if (!chosenSyllabusEntry) {
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i].detail.syllabus) {
        chosenSyllabusEntry = sorted[i];
        break;
      }
    }
  }

  // Pick books atomically: prefer chosen syllabus semester's books, else latest semester with any books
  let booksEntry = null;
  if (
    chosenSyllabusEntry &&
    (chosenSyllabusEntry.detail.textbooks.length > 0 || chosenSyllabusEntry.detail.reference_books.length > 0)
  ) {
    booksEntry = chosenSyllabusEntry;
  } else {
    for (let i = sorted.length - 1; i >= 0; i--) {
      if (sorted[i].detail.textbooks.length > 0 || sorted[i].detail.reference_books.length > 0) {
        booksEntry = sorted[i];
        break;
      }
    }
  }

  const syl = chosenSyllabusEntry?.detail.syllabus || null;

  return {
    course_kind,
    name_en,
    category,
    category_code,
    class_hour,
    credit,
    institute,
    syllabus_id: syl?.syllabus_id ?? null,
    syllabus_semester: chosenSyllabusEntry?.semester ?? null,
    description: syl?.description ?? null,
    description_en: syl?.description_en ?? null,
    teaching_objectives: syl?.teaching_objectives ?? null,
    teaching_objectives_en: syl?.teaching_objectives_en ?? null,
    teaching_methods: syl?.teaching_methods ?? null,
    teaching_methods_en: syl?.teaching_methods_en ?? null,
    content_schedule_html: syl?.content_schedule_html ?? null,
    content_schedule_en_html: syl?.content_schedule_en_html ?? null,
    assessment_criteria: syl?.assessment_criteria ?? null,
    assessment_criteria_en: syl?.assessment_criteria_en ?? null,
    academic_integrity: syl?.academic_integrity ?? null,
    academic_integrity_en: syl?.academic_integrity_en ?? null,
    other_information: syl?.other_information ?? null,
    other_information_en: syl?.other_information_en ?? null,
    textbooks: booksEntry?.detail.textbooks ?? [],
    reference_books: booksEntry?.detail.reference_books ?? [],
  };
}

/**
 * Builds a normalized `course_sections` record from a list item, optional normalized detail,
 * and optional timetable_list slots.
 */
export function buildCourseSectionRecord({
  listItem,
  detail,
  timetableSlots = [],
  courseId,
  courseGroupId = null,
}) {
  const semester = listItem.semester_show_name || listItem.semester_teaching_courses || "";
  const serialNumber = normalizeSerialNumber(listItem.serialNumber);
  const code = cleanPlainText(listItem.courseNumber) || "";
  const { sectionTeachers, formalTeachers } = classifySectionTeachers(
    listItem.teacher || [],
    listItem.teacher_names || [],
  );

  // Classrooms: if timetable slots exist, deduplicate all classrooms from timetable;
  // otherwise use historical single classroom from detail.area_name.
  const classrooms = [];
  const seenRooms = new Set();
  if (Array.isArray(timetableSlots) && timetableSlots.length > 0) {
    for (const sl of timetableSlots) {
      if (sl.area_name && !seenRooms.has(sl.area_name)) {
        seenRooms.add(sl.area_name);
        classrooms.push(sl.area_name);
      }
    }
  } else if (detail?.area_name) {
    classrooms.push(detail.area_name);
  }

  const platformLinks = normalizePlatformLinks(detail?.extendMessage, {
    semester,
    serialNumber,
    formalTeachers,
  });

  const joinNum = Number(listItem.join);
  const hitsNum = Number(listItem.hits);

  return {
    course_id: courseId,
    course_group_id: courseGroupId,
    code,
    serial_number: serialNumber,
    semester,
    comment_semester: parseSemesterToCommentCode(semester),
    course_kind: detail?.kind ?? null,
    institute: detail?.institute ?? null,
    student_count: Number.isFinite(joinNum) ? joinNum : null,
    elrc_hits: Number.isFinite(hitsNum) ? hitsNum : null,
    elrc_content_id: cleanPlainText(listItem.contentId_),
    elrc_cover: cleanPlainText(listItem.cover),
    syllabus_id: detail?.syllabus?.syllabus_id ?? null,
    area_code: detail?.area_code ?? null,
    area_name: detail?.area_name ?? null,
    classrooms,
    teachers: sectionTeachers,
    platform_links: platformLinks,
    schedules: Array.isArray(timetableSlots) ? timetableSlots : [],
  };
}

// ── Network Fetchers (with retries) ──

export async function fetchJsonWithRetry(url, { retries = 3, retryDelayMs = 400 } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) {
        if (resp.status >= 500 && attempt < retries) {
          await sleep(retryDelayMs * attempt);
          continue;
        }
        return null;
      }
      return await resp.json();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(retryDelayMs * attempt);
    }
  }
  if (lastErr) throw lastErr;
  return null;
}

export async function fetchCourseList(semInfo = null, { delayMs = 80, onPage } = {}) {
  const allCourses = [];
  let page = 1;
  let pageSize = 100;
  let totalPages = 1;

  while (true) {
    if (onPage) onPage(page, totalPages);
    const params = new URLSearchParams({
      page: String(page),
      size: String(pageSize),
      courseType: "2",
    });
    if (semInfo) params.set("semester", semInfo.fullLabel);

    const data = await fetchJsonWithRetry(`${ELRC_BASE}/learn/shanghai/tech/get/course?${params}`);
    const results = data?.data?.results || [];
    if (results.length === 0) break;

    allCourses.push(...results);

    if (page === 1) {
      pageSize = data.data.size || pageSize;
      const total = data.data.total || 0;
      totalPages = Math.ceil(total / pageSize);
    }

    if (page >= totalPages) break;
    page++;
    await sleep(delayMs);
  }

  return allCourses;
}

export async function fetchCourseDetailFrom(endpoint, serialNumber, courseNumber, semInfo) {
  const params = new URLSearchParams({
    semester: semInfo.year,
    term: semInfo.termNum,
    course_no: serialNumber,
    course_id: courseNumber || "undefined",
  });

  const data = await fetchJsonWithRetry(
    `${ELRC_BASE}/shanghaitechdatasync/datasync/${endpoint}/?${params}`,
  );
  if (!data || data.error_code !== "shanghaitech.0000.0000") return null;
  return data.extend_message || null;
}

export async function fetchCourseDetail(serialNumber, courseNumber, semInfo) {
  const bkExt = await fetchCourseDetailFrom("bksCourse", serialNumber, courseNumber, semInfo);
  const bkDetail = normalizeCourseDetail(bkExt, "bk");
  if (bkDetail) return bkDetail;

  const yjsExt = await fetchCourseDetailFrom("yjsCourse", serialNumber, courseNumber, semInfo);
  return normalizeCourseDetail(yjsExt, "yjs");
}

export async function fetchAreaTree() {
  const data = await fetchJsonWithRetry(`${ELRC_BASE}/ipingestman/area_tree/`);
  const payload = data?.extend_message ?? data?.data ?? null;
  if (!payload) return [];

  const nodes = [];
  function walk(node, parentId = null) {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const n of node) walk(n, parentId);
      return;
    }
    const id = Number(node.id);
    if (Number.isFinite(id)) {
      nodes.push({
        area_id: id,
        code: cleanPlainText(node.code),
        name: cleanPlainText(node.name) || String(id),
        fullname: cleanPlainText(node.area_fullname),
        type: cleanPlainText(node.type),
        parent_id: parentId,
      });
    }
    if (Array.isArray(node.children)) {
      for (const ch of node.children) walk(ch, Number.isFinite(id) ? id : parentId);
    }
  }
  walk(payload, null);
  return nodes;
}

// ── Timetable scanner (for current/future semesters) ──

function formatTime(h, m) {
  return `${String(Number(h) || 0).padStart(2, "0")}:${String(Number(m) || 0).padStart(2, "0")}`;
}

function parseSectionSlots(sectionStr) {
  const nums = String(sectionStr || "")
    .split(",")
    .map((x) => parseInt(x.trim(), 10))
    .filter(Number.isFinite);
  if (nums.length === 0) return { slot_start: null, slot_stop: null };
  return { slot_start: Math.min(...nums), slot_stop: Math.max(...nums) };
}

function parseWeeksArray(weeksStr) {
  try {
    const arr = JSON.parse(weeksStr);
    if (Array.isArray(arr)) return [...new Set(arr.map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
  } catch {}
  return [];
}

function getSemesterDateWindow(semInfo) {
  if (semInfo.termNum === "1") {
    return { start: `${semInfo.startYear}-09-01`, end: `${semInfo.endYear}-01-25` };
  }
  if (semInfo.termNum === "2") {
    return { start: `${semInfo.endYear}-02-10`, end: `${semInfo.endYear}-07-05` };
  }
  return { start: `${semInfo.endYear}-06-20`, end: `${semInfo.endYear}-08-31` };
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Scans ELRC `timetable_list` for a semester and returns a Map of
 * normalized `serial_number` -> deduplicated, sorted `SectionScheduleSlot[]`.
 *
 * Uses a fast weekly probe first: if the semester is not currently active in
 * ELRC's timetable_list (e.g. historical semesters), returns an empty Map in ~15 requests.
 */
export async function fetchTimetableForSemester(
  semInfo,
  areaById = new Map(),
  { delayMs = 45, onProgress } = {},
) {
  const { start, end } = getSemesterDateWindow(semInfo);

  // Phase 1: probe every 7 days (Wednesdays/weekdays) to locate active dates
  const activeProbeDates = [];
  for (let cur = start; cur <= end; cur = addDays(cur, 7)) {
    const res = await fetchJsonWithRetry(
      `${ELRC_BASE}/ipingestman/schedule/supervision/timetable_list?class_date=${cur}`,
    );
    const list = Array.isArray(res?.extend_message) ? res.extend_message : [];
    if (list.some((x) => x.semester === semInfo.fullLabel)) {
      activeProbeDates.push(cur);
    }
    await sleep(delayMs);
  }

  const bySerial = new Map();
  if (activeProbeDates.length === 0) {
    return { bySerial, scannedDays: 0, matchedSlots: 0 };
  }

  // Phase 2: scan every single day in [firstActive - 7d, lastActive + 7d]
  const scanStart = addDays(activeProbeDates[0], -7) < start ? start : addDays(activeProbeDates[0], -7);
  const scanEnd = addDays(activeProbeDates[activeProbeDates.length - 1], 7) > end
    ? end
    : addDays(activeProbeDates[activeProbeDates.length - 1], 7);

  const dates = [];
  for (let cur = scanStart; cur <= scanEnd; cur = addDays(cur, 1)) dates.push(cur);

  const dedupSeen = new Set();
  let matchedSlots = 0;

  for (let i = 0; i < dates.length; i++) {
    const dt = dates[i];
    if (onProgress) onProgress(i + 1, dates.length, dt);

    const res = await fetchJsonWithRetry(
      `${ELRC_BASE}/ipingestman/schedule/supervision/timetable_list?class_date=${dt}`,
    );
    const list = Array.isArray(res?.extend_message) ? res.extend_message : [];
    for (const h of list) {
      if (h.semester !== semInfo.fullLabel) continue;
      const serial = normalizeSerialNumber(h.course_no);
      if (!serial) continue;

      const { slot_start, slot_stop } = parseSectionSlots(h.course_section);
      const weeks = parseWeeksArray(h.class_weekly);
      const areaId = Number(h.js_id);
      const validAreaId = Number.isFinite(areaId) ? areaId : null;
      const areaMeta = validAreaId !== null ? areaById.get(validAreaId) : null;

      const tIds = String(h.teacher || "")
        .split(",")
        .map((x) => parseInt(x.trim(), 10))
        .filter(Number.isFinite);
      const tNames = String(h.teacher_name || "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      const teachers = tNames.map((name, idx) => ({ uni_id: tIds[idx] ?? null, name }));

      const slot = {
        day_of_week: Number(h.week_day) || 0,
        slot_start,
        slot_stop,
        start_time: formatTime(h.start_hour, h.start_minute),
        end_time: formatTime(h.end_hour, h.end_minute),
        weeks,
        area_id: validAreaId,
        area_code: areaMeta?.code ?? null,
        area_name: cleanPlainText(h.school_js_name) || areaMeta?.name || null,
        building_name: cleanPlainText(h.school_jxl_name),
        teachers,
      };

      const dedupKey = `${serial}|${slot.day_of_week}|${slot.slot_start}-${slot.slot_stop}|${slot.area_id}|${slot.weeks.join(",")}|${tIds.join(",")}`;
      if (dedupSeen.has(dedupKey)) continue;
      dedupSeen.add(dedupKey);

      if (!bySerial.has(serial)) bySerial.set(serial, []);
      bySerial.get(serial).push(slot);
      matchedSlots++;
    }
    await sleep(delayMs);
  }

  for (const slots of bySerial.values()) {
    slots.sort(
      (a, b) =>
        (a.weeks[0] ?? 0) - (b.weeks[0] ?? 0) ||
        a.day_of_week - b.day_of_week ||
        (a.slot_start ?? 0) - (b.slot_start ?? 0) ||
        String(a.area_name || "").localeCompare(String(b.area_name || "")),
    );
  }

  return { bySerial, scannedDays: dates.length, matchedSlots };
}

// ── Idempotent Database Upsert Helpers ──

export async function upsertElrcAreas(sql, areas) {
  if (!Array.isArray(areas) || areas.length === 0) return 0;
  const BATCH = 100;
  for (let i = 0; i < areas.length; i += BATCH) {
    const chunk = areas.slice(i, i + BATCH);
    const params = [];
    const valuesSql = chunk.map((a) => {
      const base = params.length;
      params.push(a.area_id, a.code, a.name, a.fullname, a.type, a.parent_id);
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, NOW())`;
    });
    await sql.unsafe(
      `INSERT INTO elrc_areas (area_id, code, name, fullname, type, parent_id, updated_at)
       VALUES ${valuesSql.join(", ")}
       ON CONFLICT (area_id) DO UPDATE SET
         code = EXCLUDED.code,
         name = EXCLUDED.name,
         fullname = EXCLUDED.fullname,
         type = EXCLUDED.type,
         parent_id = EXCLUDED.parent_id,
         updated_at = NOW()`,
      params,
    );
  }
  return areas.length;
}

/**
 * Upserts a `course_profiles` row.
 * Never overwrites a newer semester's syllabus with an older semester's syllabus.
 */
export async function upsertCourseProfile(sql, courseId, profile) {
  if (!profile) return;
  const textbooksJson = JSON.stringify(profile.textbooks || []);
  const refBooksJson = JSON.stringify(profile.reference_books || []);

  await sql`
    INSERT INTO course_profiles (
      course_id, course_kind, name_en, category, category_code, class_hour,
      syllabus_id, syllabus_semester,
      description, description_en,
      teaching_objectives, teaching_objectives_en,
      teaching_methods, teaching_methods_en,
      content_schedule_html, content_schedule_en_html,
      assessment_criteria, assessment_criteria_en,
      academic_integrity, academic_integrity_en,
      other_information, other_information_en,
      textbooks, reference_books, elrc_synced_at, created_at, updated_at
    ) VALUES (
      ${courseId}, ${profile.course_kind}, ${profile.name_en}, ${profile.category}, ${profile.category_code}, ${profile.class_hour},
      ${profile.syllabus_id}, ${profile.syllabus_semester},
      ${profile.description}, ${profile.description_en},
      ${profile.teaching_objectives}, ${profile.teaching_objectives_en},
      ${profile.teaching_methods}, ${profile.teaching_methods_en},
      ${profile.content_schedule_html}, ${profile.content_schedule_en_html},
      ${profile.assessment_criteria}, ${profile.assessment_criteria_en},
      ${profile.academic_integrity}, ${profile.academic_integrity_en},
      ${profile.other_information}, ${profile.other_information_en},
      ${textbooksJson}::text::jsonb,
      ${refBooksJson}::text::jsonb,
      NOW(), NOW(), NOW()
    )
    ON CONFLICT (course_id) DO UPDATE SET
      course_kind = COALESCE(EXCLUDED.course_kind, course_profiles.course_kind),
      name_en = COALESCE(EXCLUDED.name_en, course_profiles.name_en),
      category = COALESCE(EXCLUDED.category, course_profiles.category),
      category_code = COALESCE(EXCLUDED.category_code, course_profiles.category_code),
      class_hour = COALESCE(EXCLUDED.class_hour, course_profiles.class_hour),
      syllabus_id = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.syllabus_id ELSE course_profiles.syllabus_id END,
      syllabus_semester = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.syllabus_semester ELSE course_profiles.syllabus_semester END,
      description = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.description ELSE course_profiles.description END,
      description_en = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.description_en ELSE course_profiles.description_en END,
      teaching_objectives = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.teaching_objectives ELSE course_profiles.teaching_objectives END,
      teaching_objectives_en = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.teaching_objectives_en ELSE course_profiles.teaching_objectives_en END,
      teaching_methods = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.teaching_methods ELSE course_profiles.teaching_methods END,
      teaching_methods_en = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.teaching_methods_en ELSE course_profiles.teaching_methods_en END,
      content_schedule_html = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.content_schedule_html ELSE course_profiles.content_schedule_html END,
      content_schedule_en_html = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.content_schedule_en_html ELSE course_profiles.content_schedule_en_html END,
      assessment_criteria = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.assessment_criteria ELSE course_profiles.assessment_criteria END,
      assessment_criteria_en = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.assessment_criteria_en ELSE course_profiles.assessment_criteria_en END,
      academic_integrity = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.academic_integrity ELSE course_profiles.academic_integrity END,
      academic_integrity_en = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.academic_integrity_en ELSE course_profiles.academic_integrity_en END,
      other_information = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.other_information ELSE course_profiles.other_information END,
      other_information_en = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.other_information_en ELSE course_profiles.other_information_en END,
      textbooks = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.textbooks ELSE course_profiles.textbooks END,
      reference_books = CASE
        WHEN course_profiles.syllabus_semester IS NULL OR (EXCLUDED.syllabus_semester IS NOT NULL AND EXCLUDED.syllabus_semester >= course_profiles.syllabus_semester)
        THEN EXCLUDED.reference_books ELSE course_profiles.reference_books END,
      elrc_synced_at = NOW(),
      updated_at = NOW(),
      deleted_at = NULL`;
}

/**
 * Upserts a `course_sections` row keyed by `(semester, serial_number)`.
 * Safeguard: NEVER wipes previously stored non-empty `schedules` or `classrooms`
 * if an incoming sync has empty `schedules` (e.g. after ELRC clears past timetables).
 */
export async function upsertCourseSection(sql, section) {
  return upsertCourseSectionsBatch(sql, [section]);
}

export async function upsertCourseSectionsBatch(sql, sections) {
  if (!Array.isArray(sections) || sections.length === 0) return 0;
  const BATCH = 100;
  for (let i = 0; i < sections.length; i += BATCH) {
    const chunk = sections.slice(i, i + BATCH);
    const params = [];
    const valuesSql = chunk.map((s) => {
      const b = params.length;
      params.push(
        s.course_id,
        s.course_group_id,
        s.code,
        s.serial_number,
        s.semester,
        s.comment_semester,
        s.course_kind,
        s.institute,
        s.student_count,
        s.elrc_hits,
        s.elrc_content_id,
        s.elrc_cover,
        s.syllabus_id,
        s.area_code,
        s.area_name,
        JSON.stringify(s.classrooms || []),
        JSON.stringify(s.teachers || []),
        JSON.stringify(s.platform_links || []),
        JSON.stringify(s.schedules || []),
      );
      return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9}, $${b + 10}, $${b + 11}, $${b + 12}, $${b + 13}, $${b + 14}, $${b + 15}, $${b + 16}::text::jsonb, $${b + 17}::text::jsonb, $${b + 18}::text::jsonb, $${b + 19}::text::jsonb, NOW(), NOW(), NOW())`;
    });

    await sql.unsafe(
      `INSERT INTO course_sections (
        course_id, course_group_id, code, serial_number, semester, comment_semester,
        course_kind, institute, student_count, elrc_hits, elrc_content_id, elrc_cover,
        syllabus_id, area_code, area_name, classrooms, teachers, platform_links, schedules,
        synced_at, created_at, updated_at
      ) VALUES ${valuesSql.join(", ")}
      ON CONFLICT (semester, serial_number) DO UPDATE SET
        course_id = EXCLUDED.course_id,
        course_group_id = COALESCE(EXCLUDED.course_group_id, course_sections.course_group_id),
        code = EXCLUDED.code,
        comment_semester = COALESCE(EXCLUDED.comment_semester, course_sections.comment_semester),
        course_kind = COALESCE(EXCLUDED.course_kind, course_sections.course_kind),
        institute = COALESCE(EXCLUDED.institute, course_sections.institute),
        student_count = COALESCE(EXCLUDED.student_count, course_sections.student_count),
        elrc_hits = COALESCE(EXCLUDED.elrc_hits, course_sections.elrc_hits),
        elrc_content_id = COALESCE(EXCLUDED.elrc_content_id, course_sections.elrc_content_id),
        elrc_cover = COALESCE(EXCLUDED.elrc_cover, course_sections.elrc_cover),
        syllabus_id = COALESCE(EXCLUDED.syllabus_id, course_sections.syllabus_id),
        area_code = COALESCE(EXCLUDED.area_code, course_sections.area_code),
        area_name = COALESCE(EXCLUDED.area_name, course_sections.area_name),
        classrooms = CASE
          WHEN jsonb_array_length(EXCLUDED.schedules) > 0 THEN EXCLUDED.classrooms
          WHEN jsonb_array_length(course_sections.schedules) > 0 THEN course_sections.classrooms
          WHEN jsonb_array_length(EXCLUDED.classrooms) > 0 THEN EXCLUDED.classrooms
          ELSE course_sections.classrooms
        END,
        teachers = CASE
          WHEN jsonb_array_length(EXCLUDED.teachers) > 0 THEN EXCLUDED.teachers
          ELSE course_sections.teachers
        END,
        platform_links = CASE
          WHEN jsonb_array_length(EXCLUDED.platform_links) > 0 THEN EXCLUDED.platform_links
          ELSE course_sections.platform_links
        END,
        schedules = CASE
          WHEN jsonb_array_length(EXCLUDED.schedules) > 0 THEN EXCLUDED.schedules
          ELSE course_sections.schedules
        END,
        synced_at = NOW(),
        updated_at = NOW(),
        deleted_at = NULL`,
      params,
    );
  }
  return sections.length;
}

/**
 * Updates lightweight search/filter columns on `courses`, plus optionally repairs
 * missing credit (0) or missing institute (empty / "未知单位").
 */
export async function updateCourseLightweightFields(
  sql,
  existingCourse,
  { name_en, category, class_hour, latest_semester, credit, institute },
  { fixMissingBasics = false } = {},
) {
  const nextLatestSem =
    latest_semester && compareSemester(latest_semester, existingCourse.latest_semester) > 0
      ? latest_semester
      : existingCourse.latest_semester || latest_semester || null;

  const shouldFixCredit =
    fixMissingBasics && (!existingCourse.credit || Number(existingCourse.credit) === 0) && credit !== null && credit > 0;
  const shouldFixInstitute =
    fixMissingBasics &&
    (!existingCourse.institute || existingCourse.institute === "" || existingCourse.institute === "未知单位") &&
    Boolean(institute);

  await sql`
    UPDATE courses SET
      name_en = COALESCE(${name_en}, name_en),
      category = COALESCE(${category}, category),
      class_hour = COALESCE(${class_hour}, class_hour),
      latest_semester = ${nextLatestSem},
      credit = ${shouldFixCredit ? credit : Number(existingCourse.credit) || 0},
      institute = ${shouldFixInstitute ? institute : (existingCourse.institute || "")},
      updated_at = NOW()
    WHERE id = ${existingCourse.id}`;

  return { fixedCredit: shouldFixCredit, fixedInstitute: shouldFixInstitute };
}
