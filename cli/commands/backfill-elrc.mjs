import { existsSync, readFileSync, readdirSync } from "fs";
import { join, resolve } from "path";
import readline from "readline";
import { sql } from "../db.mjs";
import {
  TEACHER_OTHER_ID,
  TEACHER_ASSISTANT_ID,
  compareSemester,
  normalizeSerialNumber,
  normalizeCourseDetail,
  classifySectionTeachers,
  buildCourseProfileFromHistory,
  buildCourseSectionRecord,
  upsertElrcAreas,
  upsertCourseProfile,
  upsertCourseSectionsBatch,
  updateCourseLightweightFields,
} from "../lib/elrc.mjs";

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, "utf-8"));
}

async function confirm(message) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolveAnswer) => {
    rl.question(`${message} (yes/no): `, (answer) => {
      rl.close();
      resolveAnswer(answer.toLowerCase() === "yes");
    });
  });
}

function resolveMatchedGroupId(listItem, dbCourseCode, dbTeachersByUni, dbTeachersByName, dbGroupMap) {
  const { formalTeachers, useAssistantFallback, useOtherFallback } = classifySectionTeachers(
    listItem.teacher || [],
    listItem.teacher_names || [],
  );

  let teacherIds = [];
  if (useAssistantFallback) {
    teacherIds = [TEACHER_ASSISTANT_ID];
  } else if (useOtherFallback) {
    teacherIds = [TEACHER_OTHER_ID];
  } else {
    for (const ft of formalTeachers) {
      const dbT =
        (ft.uni_id !== null && dbTeachersByUni.get(String(ft.uni_id))) ||
        (ft.name && dbTeachersByName.get(ft.name)?.length === 1 ? dbTeachersByName.get(ft.name)[0] : null);
      if (!dbT) return null; // Any unresolved formal teacher -> don't guess group
      teacherIds.push(Number(dbT.id));
    }
  }

  const key = [...new Set(teacherIds)].sort((a, b) => a - b).join(",");
  return dbGroupMap.get(dbCourseCode)?.get(key) ?? null;
}

/**
 * Backfills ELRC profiles, historical sections, per-year Blackboard/EYun links,
 * and captured timetables from an offline snapshot into EXISTING DB courses.
 *
 * Does NOT create new courses and does NOT create historical course_groups.
 */
export async function backfillElrc(
  snapshotDir,
  { dryRun = false, fixMissingBasics = true, yes = false, limit = 0 } = {},
) {
  const absDir = resolve(snapshotDir);
  if (!existsSync(absDir)) {
    throw new Error(`Snapshot directory not found: ${absDir}`);
  }

  const listPath = join(absDir, "course_list.json");
  if (!existsSync(listPath)) {
    throw new Error(`Missing course_list.json in ${absDir}`);
  }

  const courseList = readJson(listPath);
  const areaPath = join(absDir, "area_tree.json");
  const areas = existsSync(areaPath) ? readJson(areaPath) : [];

  // Load any timetable_*.json files
  const timetablesBySem = new Map();
  for (const f of readdirSync(absDir)) {
    const m = f.match(/^timetable_(\d{4}-\d{4}-[123])\.json$/);
    if (!m) continue;
    const tt = readJson(join(absDir, f));
    timetablesBySem.set(m[1], tt.by_serial || {});
  }

  // Load details/<semester>.json
  const detailsBySem = new Map();
  const detailsDir = join(absDir, "details");
  if (existsSync(detailsDir)) {
    for (const f of readdirSync(detailsDir)) {
      const m = f.match(/^(\d{4}-\d{4}-[123])\.json$/);
      if (!m) continue;
      detailsBySem.set(m[1], readJson(join(detailsDir, f)));
    }
  }

  // Verify schema exists before proceeding
  const schemaTables = await sql`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('course_profiles', 'course_sections', 'elrc_areas')`;
  const hasNewTables = schemaTables.length === 3;
  if (!hasNewTables && !dryRun) {
    throw new Error("ELRC tables missing. Run `pnpm cli apply_elrc_schema` first.");
  }

  // Prefetch existing DB courses, teachers, groups
  const dbCourses = hasNewTables
    ? await sql`SELECT id, code, name, institute, credit, name_en, category, class_hour, latest_semester FROM courses WHERE deleted_at IS NULL`
    : await sql`SELECT id, code, name, institute, credit FROM courses WHERE deleted_at IS NULL`;
  const dbCourseByCode = new Map(dbCourses.map((c) => [c.code, c]));

  const dbTeachers = await sql`SELECT id, name, uni_id FROM teachers WHERE deleted_at IS NULL`;
  const dbTeachersByUni = new Map();
  const dbTeachersByName = new Map();
  for (const t of dbTeachers) {
    if (t.uni_id) dbTeachersByUni.set(String(t.uni_id), t);
    if (t.name) {
      if (!dbTeachersByName.has(t.name)) dbTeachersByName.set(t.name, []);
      dbTeachersByName.get(t.name).push(t);
    }
  }

  const groupRows = await sql`
    SELECT cg.id AS group_id, c.code, array_agg(cgt.teacher_id ORDER BY cgt.teacher_id) AS teacher_ids
    FROM course_groups cg
    INNER JOIN courses c ON c.id = cg.course_id
    INNER JOIN coursegroup_teachers cgt ON cgt.course_group_id = cg.id
    WHERE cg.deleted_at IS NULL AND c.deleted_at IS NULL
    GROUP BY cg.id, c.code`;
  const dbGroupMap = new Map();
  for (const r of groupRows) {
    if (!dbGroupMap.has(r.code)) dbGroupMap.set(r.code, new Map());
    const key = [...new Set((r.teacher_ids || []).map(Number))].sort((a, b) => a - b).join(",");
    dbGroupMap.get(r.code).set(key, Number(r.group_id));
  }

  // Group snapshot list items by existing DB course code
  const itemsByCode = new Map();
  let skippedNotInDb = 0;
  for (const item of courseList) {
    const code = item.courseNumber;
    const sem = item.semester_show_name || item.semester_teaching_courses;
    if (!code || !sem || !/^\d{4}-\d{4}-[123]$/.test(sem)) continue;
    if (!dbCourseByCode.has(code)) {
      skippedNotInDb++;
      continue;
    }
    if (!itemsByCode.has(code)) itemsByCode.set(code, []);
    itemsByCode.get(code).push(item);
  }

  const targetCodes = [...itemsByCode.keys()].sort();
  const slicedCodes = limit > 0 ? targetCodes.slice(0, limit) : targetCodes;

  // Build plan in memory
  const plan = [];
  let totalSections = 0;
  let sectionsWithTimetable = 0;
  let sectionsWithPlatformLinks = 0;
  let sectionsWithGroup = 0;
  let profilesWithSyllabus = 0;
  let profilesWithBooks = 0;
  const creditFixes = [];
  const instituteFixes = [];

  for (const code of slicedCodes) {
    const dbCourse = dbCourseByCode.get(code);
    const items = itemsByCode
      .get(code)
      .slice()
      .sort(
        (a, b) =>
          compareSemester(a.semester_show_name, b.semester_show_name) ||
          normalizeSerialNumber(a.serialNumber).localeCompare(normalizeSerialNumber(b.serialNumber)),
      );

    // Deduplicate same (semester, normalized serialNumber)
    const dedupItems = [];
    const seenSemSerial = new Set();
    for (const it of items) {
      const sem = it.semester_show_name || it.semester_teaching_courses;
      const serial = normalizeSerialNumber(it.serialNumber);
      if (!serial) continue;
      const k = `${sem}|${serial}`;
      if (seenSemSerial.has(k)) continue;
      seenSemSerial.add(k);
      dedupItems.push(it);
    }

    const detailEntries = [];
    const sectionRecords = [];
    let latestSem = null;

    for (const item of dedupItems) {
      const sem = item.semester_show_name || item.semester_teaching_courses;
      const serial = normalizeSerialNumber(item.serialNumber);
      if (!latestSem || compareSemester(sem, latestSem) > 0) latestSem = sem;

      const rawDetail = detailsBySem.get(sem)?.[serial] || null;
      const detail = rawDetail ? normalizeCourseDetail(rawDetail.extendMessage, rawDetail.kind) : null;
      if (detail) detailEntries.push({ semester: sem, detail });

      const timetableSlots = timetablesBySem.get(sem)?.[serial] || [];
      const groupId = resolveMatchedGroupId(item, code, dbTeachersByUni, dbTeachersByName, dbGroupMap);
      const secRecord = buildCourseSectionRecord({
        listItem: item,
        detail,
        timetableSlots,
        courseId: Number(dbCourse.id),
        courseGroupId: groupId,
      });

      sectionRecords.push(secRecord);
      totalSections++;
      if (secRecord.schedules.length > 0) sectionsWithTimetable++;
      if (secRecord.platform_links.length > 0) sectionsWithPlatformLinks++;
      if (secRecord.course_group_id !== null) sectionsWithGroup++;
    }

    const profile = buildCourseProfileFromHistory(detailEntries);
    if (profile?.syllabus_id) profilesWithSyllabus++;
    if (profile && (profile.textbooks.length > 0 || profile.reference_books.length > 0)) profilesWithBooks++;

    if (fixMissingBasics && (!dbCourse.credit || Number(dbCourse.credit) === 0) && profile?.credit > 0) {
      creditFixes.push({ code, name: dbCourse.name, from: Number(dbCourse.credit) || 0, to: profile.credit });
    }
    if (
      fixMissingBasics &&
      (!dbCourse.institute || dbCourse.institute === "" || dbCourse.institute === "未知单位") &&
      profile?.institute
    ) {
      instituteFixes.push({ code, name: dbCourse.name, from: dbCourse.institute || "(空)", to: profile.institute });
    }

    plan.push({ dbCourse, profile, sectionRecords, latestSem });
  }

  // Print preview report
  const divider = "─".repeat(64);
  console.log(`\n${divider}`);
  console.log(`  ELRC Backfill Preview ${dryRun ? "(DRY RUN)" : ""}`);
  console.log(`${divider}\n`);
  console.log(`  Snapshot directory:        ${absDir}`);
  console.log(`  DB active courses:         ${dbCourses.length}`);
  console.log(`  Matched courses to fill:   ${plan.length} (${((plan.length / dbCourses.length) * 100).toFixed(1)}%)`);
  console.log(`  Snapshot sections skipped: ${skippedNotInDb} (courses not in DB)`);
  console.log(`  elrc_areas to upsert:      ${areas.length}`);
  console.log(`  Profiles with syllabus:    ${profilesWithSyllabus}`);
  console.log(`  Profiles with books:       ${profilesWithBooks}`);
  console.log(`  Sections to upsert:        ${totalSections}`);
  console.log(`    - with full timetable:   ${sectionsWithTimetable}`);
  console.log(`    - with BB/EYun links:    ${sectionsWithPlatformLinks}`);
  console.log(`    - linked to group_id:    ${sectionsWithGroup}`);
  console.log(`  Missing credit fixes:      ${creditFixes.length}`);
  console.log(`  Missing institute fixes:   ${instituteFixes.length}`);

  if (creditFixes.length > 0) {
    console.log(`\n  Sample credit fixes (up to 10):`);
    for (const f of creditFixes.slice(0, 10)) {
      console.log(`    ~ ${f.code.padEnd(10)} ${f.name}: ${f.from} -> ${f.to} 学分`);
    }
  }
  if (instituteFixes.length > 0) {
    console.log(`\n  Sample institute fixes (up to 10):`);
    for (const f of instituteFixes.slice(0, 10)) {
      console.log(`    ~ ${f.code.padEnd(10)} ${f.name}: ${f.from} -> ${f.to}`);
    }
  }
  console.log(`\n${divider}\n`);

  if (dryRun) {
    console.log("Dry run complete. No changes were made.");
    return;
  }

  if (!yes) {
    const ok = await confirm(`Apply backfill to ${plan.length} courses (${totalSections} sections)?`);
    if (!ok) {
      console.log("Aborted.");
      return;
    }
  }

  // Execute idempotent batched upserts
  if (areas.length > 0) {
    const nAreas = await upsertElrcAreas(sql, areas);
    console.log(`Upserted ${nAreas} elrc_areas.`);
  }

  let doneCourses = 0;
  let fixedCredits = 0;
  let fixedInstitutes = 0;
  const allSections = [];

  // Process course profiles & lightweight updates with bounded concurrency (8)
  let cursor = 0;
  async function courseWorker() {
    while (true) {
      const idx = cursor++;
      if (idx >= plan.length) break;
      const { dbCourse, profile, sectionRecords, latestSem } = plan[idx];
      if (profile) {
        await upsertCourseProfile(sql, Number(dbCourse.id), profile);
      }
      const fixRes = await updateCourseLightweightFields(
        sql,
        dbCourse,
        {
          name_en: profile?.name_en ?? null,
          category: profile?.category ?? null,
          class_hour: profile?.class_hour ?? null,
          latest_semester: latestSem,
          credit: profile?.credit ?? null,
          institute: profile?.institute ?? null,
        },
        { fixMissingBasics },
      );
      if (fixRes.fixedCredit) fixedCredits++;
      if (fixRes.fixedInstitute) fixedInstitutes++;
      for (const sec of sectionRecords) allSections.push(sec);
      doneCourses++;
      if (doneCourses % 25 === 0 || doneCourses === plan.length) {
        process.stdout.write(`\rUpserted profiles/courses: ${doneCourses}/${plan.length}`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(8, plan.length || 1) }, () => courseWorker()));
  console.log("");

  // Deduplicate by (semester, serial_number) before batch upsert
  const uniqueSectionMap = new Map();
  for (const s of allSections) uniqueSectionMap.set(`${s.semester}|${s.serial_number}`, s);
  const uniqueSections = [...uniqueSectionMap.values()];

  let doneSections = 0;
  const SEC_BATCH = 100;
  for (let i = 0; i < uniqueSections.length; i += SEC_BATCH) {
    const chunk = uniqueSections.slice(i, i + SEC_BATCH);
    await upsertCourseSectionsBatch(sql, chunk);
    doneSections += chunk.length;
    process.stdout.write(`\rUpserted sections: ${doneSections}/${uniqueSections.length}`);
  }

  console.log(
    `\n\nFinished backfill: ${doneCourses} courses, ${doneSections} sections, ` +
    `${fixedCredits} credits fixed, ${fixedInstitutes} institutes fixed.`,
  );
}
