import readline from "readline";
import { sql } from "../db.mjs";
import {
  ELRC_BASE,
  TEACHER_OTHER_ID,
  TEACHER_ASSISTANT_ID,
  parseSemester,
  normalizeSerialNumber,
  normalizeCourseDetail,
  classifySectionTeachers,
  buildCourseProfileFromHistory,
  buildCourseSectionRecord,
  fetchCourseList,
  fetchCourseDetailFrom,
  fetchCourseDetail,
  fetchAreaTree,
  fetchTimetableForSemester,
  upsertElrcAreas,
  upsertCourseProfile,
  upsertCourseSection,
  updateCourseLightweightFields,
  sleep,
} from "../lib/elrc.mjs";

export { fetchCourseDetailFrom, normalizeCourseDetail, fetchCourseDetail };

async function confirm(message) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${message} (yes/no): `, (answer) => {
      rl.close();
      resolve(answer.toLowerCase() === "yes");
    });
  });
}

function buildCourseBasics(courseInfo, detail) {
  return {
    name: courseInfo.name_,
    credit: detail?.credit ?? null,
    institute: detail?.institute || null,
  };
}

function diffCourseBasics(existing, basics) {
  const changes = {};

  if (basics.name && basics.name !== existing.name) {
    changes.name = { from: existing.name || "", to: basics.name };
  }
  if (basics.credit !== null && Number(existing.credit) !== basics.credit) {
    changes.credit = { from: Number(existing.credit) || 0, to: basics.credit };
  }
  if (basics.institute && basics.institute !== existing.institute) {
    changes.institute = { from: existing.institute || "", to: basics.institute };
  }

  return changes;
}

function uniqueSortedNumbers(values) {
  return [...new Set(values.map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
}

function teacherIdSetKey(teacherIds) {
  return uniqueSortedNumbers(teacherIds).join(",");
}

/**
 * Computes the expected `course_groups` teacher IDs for a section, ignoring
 * `20xxxxxxxx` student TAs whenever at least one formal teacher is present.
 */
function expectedTeacherIdsForCourse(courseInfo, teachersByUniId, teachersByName) {
  const { formalTeachers, useAssistantFallback, useOtherFallback } = classifySectionTeachers(
    courseInfo.teacher || [],
    courseInfo.teacher_names || [],
  );

  if (useAssistantFallback) {
    return { teacherIds: [TEACHER_ASSISTANT_ID], hasMissingTeacher: false, missingTeacherKey: "" };
  }
  if (useOtherFallback) {
    return { teacherIds: [TEACHER_OTHER_ID], hasMissingTeacher: false, missingTeacherKey: "" };
  }

  const teacherIds = [];
  const missingKeys = [];

  for (const ft of formalTeachers) {
    const teacher =
      (ft.uni_id !== null && teachersByUniId.get(String(ft.uni_id))) ||
      (ft.name && teachersByName.get(ft.name));
    if (teacher) {
      teacherIds.push(Number(teacher.id));
    } else if (ft.uni_id !== null && ft.name) {
      missingKeys.push(`${ft.uni_id}:${ft.name}`);
    }
  }

  const hasMissingTeacher = missingKeys.length > 0;
  if (teacherIds.length === 0 && !hasMissingTeacher) teacherIds.push(TEACHER_OTHER_ID);

  return {
    teacherIds: uniqueSortedNumbers(teacherIds),
    hasMissingTeacher,
    missingTeacherKey: [...new Set(missingKeys)].sort().join(","),
  };
}

function formalTeacherCourseKey(courseInfo) {
  const { formalTeachers, useAssistantFallback } = classifySectionTeachers(
    courseInfo.teacher || [],
    courseInfo.teacher_names || [],
  );
  if (useAssistantFallback) return `${courseInfo.courseNumber}:TA`;
  const ids = formalTeachers
    .map((t) => (t.uni_id !== null ? String(t.uni_id) : t.name))
    .sort();
  return `${courseInfo.courseNumber}:${[...new Set(ids)].join(",")}`;
}

// ── ELRC teacher search (for real institute) ──

const elrcTeacherCache = new Map();

async function fetchTeacherFromELRC(name) {
  const params = new URLSearchParams({ page: "1", size: "5", name, wholeMatch: "true" });
  try {
    const resp = await fetch(`${ELRC_BASE}/learn/v1/search/history/search/teacher?${params}`);
    if (!resp.ok) return null;
    const data = await resp.json();
    return data.data?.results || [];
  } catch {
    return null;
  }
}

async function resolveTeacherInstitute(uniId, name, fallbackInstitute) {
  if (uniId && elrcTeacherCache.has(uniId)) {
    return elrcTeacherCache.get(uniId).college || fallbackInstitute;
  }

  const results = await fetchTeacherFromELRC(name);
  if (!results || results.length === 0) return fallbackInstitute;

  for (const r of results) {
    const code = parseInt(r.userCode, 10);
    if (code) elrcTeacherCache.set(code, r);
  }

  if (uniId) {
    const match = results.find((r) => String(r.userCode) === String(uniId));
    if (match?.college) return match.college;
  }

  if (results.length === 1 && results[0].college) return results[0].college;
  return fallbackInstitute;
}

// ── Dry-run analysis (caches details in memory to avoid double-fetching!) ──

async function analyzeCourses(courses, semInfo, { updateExisting = false } = {}) {
  const newCourses = [];
  const existingCourses = [];
  const courseUpdates = [];
  const teacherSyncCourses = [];
  const newTeachers = []; // { name, uniId, institute }
  const detailBySerial = new Map(); // normalized serial -> normalized detail | null
  const seenTeacherSyncKeys = new Set();
  const seenNewCourseKeys = new Set();
  const seenUpdateCodes = new Set();
  const allFormalTeacherNames = new Set();
  const seenNewTeachers = new Set();
  let studentTaSkipped = 0;

  const existingCoursesByCode = new Map();
  const rows = await sql`SELECT id, name, institute, credit, code FROM courses WHERE deleted_at IS NULL`;
  for (const r of rows) existingCoursesByCode.set(r.code, r);

  const existingTeacherNames = new Set();
  const teachersByUniId = new Map();
  const teachersByName = new Map();
  const tRows = await sql`SELECT id, name, uni_id FROM teachers WHERE deleted_at IS NULL`;
  for (const r of tRows) {
    existingTeacherNames.add(r.name);
    if (r.uni_id !== null && r.uni_id !== undefined) teachersByUniId.set(String(r.uni_id), r);
    if (r.name) teachersByName.set(r.name, r);
  }

  const groupSetsByCourseCode = new Map();
  const groupRows = await sql`
    SELECT c.code, array_agg(cgt.teacher_id ORDER BY cgt.teacher_id) AS teacher_ids
    FROM course_groups cg
    INNER JOIN courses c ON c.id = cg.course_id
    INNER JOIN coursegroup_teachers cgt ON cgt.course_group_id = cg.id
    WHERE cg.deleted_at IS NULL AND c.deleted_at IS NULL
    GROUP BY c.code, cg.id`;
  for (const r of groupRows) {
    if (!groupSetsByCourseCode.has(r.code)) groupSetsByCourseCode.set(r.code, new Set());
    groupSetsByCourseCode.get(r.code).add(teacherIdSetKey(r.teacher_ids || []));
  }

  for (let i = 0; i < courses.length; i++) {
    const c = courses[i];
    const normSerial = normalizeSerialNumber(c.serialNumber);
    process.stdout.write(`\rAnalyzing ${i + 1}/${courses.length}: ${normSerial || c.courseNumber}...`.padEnd(64));

    const { formalTeachers, hasStudentTa } = classifySectionTeachers(c.teacher || [], c.teacher_names || []);
    if (hasStudentTa) studentTaSkipped++;
    for (const ft of formalTeachers) {
      if (ft.name) allFormalTeacherNames.add(ft.name);
    }

    // Fetch & cache detail once per section
    let detail = null;
    if (normSerial && detailBySerial.has(normSerial)) {
      detail = detailBySerial.get(normSerial);
    } else {
      detail = await fetchCourseDetail(c.serialNumber, c.courseNumber, semInfo);
      if (normSerial) detailBySerial.set(normSerial, detail);
      await sleep(50);
    }

    const existingCourse = existingCoursesByCode.get(c.courseNumber);
    if (existingCourse) {
      existingCourses.push(c);
      if (updateExisting && !seenUpdateCodes.has(c.courseNumber)) {
        seenUpdateCodes.add(c.courseNumber);
        const basics = buildCourseBasics(c, detail);
        const changes = diffCourseBasics(existingCourse, basics);
        if (Object.keys(changes).length > 0) {
          courseUpdates.push({ course: existingCourse, courseInfo: c, changes });
        }
      }

      const { teacherIds, hasMissingTeacher, missingTeacherKey } = expectedTeacherIdsForCourse(
        c,
        teachersByUniId,
        teachersByName,
      );
      const teacherSyncKey = `${c.courseNumber}:${teacherIdSetKey(teacherIds)}:${hasMissingTeacher ? `missing:${missingTeacherKey}` : "ready"}`;
      const existingGroupSets = groupSetsByCourseCode.get(c.courseNumber) || new Set();
      if (
        !seenTeacherSyncKeys.has(teacherSyncKey) &&
        (hasMissingTeacher || !existingGroupSets.has(teacherIdSetKey(teacherIds)))
      ) {
        seenTeacherSyncKeys.add(teacherSyncKey);
        teacherSyncCourses.push(c);
      }
    } else {
      const newCourseKey = formalTeacherCourseKey(c);
      if (!seenNewCourseKeys.has(newCourseKey)) {
        seenNewCourseKeys.add(newCourseKey);
        const basics = buildCourseBasics(c, detail);
        newCourses.push({
          ...c,
          _credit: basics.credit ?? 0,
          _institute: basics.institute || "未知单位",
        });
      }
    }

    // Only create new teacher records for formal (non-student-TA) teachers
    for (const ft of formalTeachers) {
      if (!ft.name) continue;
      const alreadyExists =
        (ft.uni_id !== null && teachersByUniId.has(String(ft.uni_id))) ||
        existingTeacherNames.has(ft.name) ||
        seenNewTeachers.has(ft.name);
      if (alreadyExists) continue;
      seenNewTeachers.add(ft.name);

      const institute = await resolveTeacherInstitute(ft.uni_id || 0, ft.name, "");
      newTeachers.push({ name: ft.name, uniId: ft.uni_id || 0, institute });
    }
  }
  console.log("");

  return {
    newCourses,
    existingCourses,
    courseUpdates,
    teacherSyncCourses,
    newTeachers,
    allTeacherNames: allFormalTeacherNames,
    detailBySerial,
    studentTaSkipped,
  };
}

function printPreview(
  { newCourses, existingCourses, courseUpdates, teacherSyncCourses, newTeachers, allTeacherNames, detailBySerial, studentTaSkipped },
  semInfo,
  { updateExisting = false, timetableStats = null } = {},
) {
  const divider = "─".repeat(60);
  const detailsFound = [...detailBySerial.values()].filter(Boolean).length;

  console.log(`\n${divider}`);
  console.log(`  ELRC Import Preview — ${semInfo.fullLabel}`);
  console.log(`${divider}\n`);

  console.log(`  Total sections from API:  ${newCourses.length + existingCourses.length}`);
  console.log(`  New courses/groups:       ${newCourses.length}`);
  console.log(`  Existing course sections: ${existingCourses.length}`);
  if (updateExisting) console.log(`  Existing course updates:  ${courseUpdates.length}`);
  console.log(`  New formal teachers:      ${newTeachers.length}`);
  console.log(`  Sections needing group:   ${newCourses.length + teacherSyncCourses.length}`);
  console.log(`  Details captured:         ${detailsFound}/${detailBySerial.size}`);
  console.log(`  Student TA filtered:      ${studentTaSkipped} sections`);
  console.log(`  Unique formal teachers:   ${allTeacherNames.size}`);
  if (timetableStats) {
    console.log(`  Timetable slots captured: ${timetableStats.matchedSlots} (${timetableStats.sections} sections)`);
  }

  if (newCourses.length > 0) {
    console.log(`\n${divider}`);
    console.log(`  New Courses (${newCourses.length})`);
    console.log(`${divider}`);
    const byInstitute = {};
    for (const c of newCourses) {
      const inst = c._institute || "未知单位";
      if (!byInstitute[inst]) byInstitute[inst] = [];
      byInstitute[inst].push(c);
    }
    for (const [inst, courses] of Object.entries(byInstitute).sort((a, b) => b[1].length - a[1].length)) {
      console.log(`\n  📚 ${inst} (${courses.length})`);
      for (const c of courses) {
        const teachers = (c.teacher_names || []).join(", ") || "未知";
        console.log(`     ${c.courseNumber.padEnd(12)} ${c.name_.padEnd(30)} ${String(c._credit).padStart(2)}学分  👤 ${teachers}`);
      }
    }
  }

  if (courseUpdates.length > 0) {
    console.log(`\n${divider}`);
    console.log(`  Existing Course Updates (${courseUpdates.length})`);
    console.log(`${divider}`);
    for (const u of courseUpdates) {
      const parts = [];
      if (u.changes.name) parts.push(`名称: ${u.changes.name.from} → ${u.changes.name.to}`);
      if (u.changes.credit) parts.push(`学分: ${u.changes.credit.from} → ${u.changes.credit.to}`);
      if (u.changes.institute) parts.push(`学院: ${u.changes.institute.from || "未知"} → ${u.changes.institute.to}`);
      console.log(`     Δ ${u.courseInfo.courseNumber.padEnd(12)} ${parts.join("; ")}`);
    }
  }

  if (newTeachers.length > 0) {
    console.log(`\n${divider}`);
    console.log(`  New Teachers (${newTeachers.length})`);
    console.log(`${divider}`);
    for (const t of newTeachers) {
      const inst = t.institute || "未知单位";
      const uid = t.uniId ? String(t.uniId) : "(无)";
      console.log(`     + ${t.name.padEnd(16)} UniID: ${uid.padEnd(8)} 学院: ${inst}`);
    }
  }

  console.log(`\n${divider}\n`);
}

// ── Execute import ──

async function findOrCreateTeacher(uniId, name, courseInstitute) {
  const institute = await resolveTeacherInstitute(uniId, name, courseInstitute);

  if (uniId) {
    const [teacher] = await sql`SELECT * FROM teachers WHERE uni_id = ${uniId} AND deleted_at IS NULL`;
    if (teacher) {
      let needUpdate = false;
      if (!teacher.name && name) needUpdate = true;
      if (institute && institute !== teacher.institute) needUpdate = true;
      if (needUpdate) {
        await sql`UPDATE teachers SET
          name = COALESCE(NULLIF(name, ''), ${name}),
          institute = ${institute || teacher.institute || ""},
          updated_at = NOW()
          WHERE id = ${teacher.id}`;
      }
      return teacher;
    }
  }

  const [byName] = await sql`SELECT * FROM teachers WHERE name = ${name} AND deleted_at IS NULL LIMIT 1`;
  if (byName) {
    const updateInst = institute || byName.institute || "";
    await sql`UPDATE teachers SET uni_id = COALESCE(NULLIF(uni_id, 0), ${uniId || 0}), institute = ${updateInst}, updated_at = NOW() WHERE id = ${byName.id}`;
    return byName;
  }

  const [newTeacher] = await sql`INSERT INTO teachers (name, uni_id, institute, job, introduction, email, photo, created_at, updated_at)
    VALUES (${name}, ${uniId || 0}, ${institute || ""}, '', '', '', '', NOW(), NOW()) RETURNING *`;
  console.log(`  + Teacher: ${name} (UniID: ${uniId || 0}, institute: ${institute})`);
  return newTeacher;
}

async function updateCourseBasics(update) {
  const nextName = update.changes.name?.to ?? update.course.name;
  const nextCredit = update.changes.credit?.to ?? (Number(update.course.credit) || 0);
  const nextInstitute = update.changes.institute?.to ?? update.course.institute ?? "";

  await sql`UPDATE courses SET
    name = ${nextName},
    credit = ${nextCredit},
    institute = ${nextInstitute},
    updated_at = NOW()
    WHERE id = ${update.course.id}`;

  console.log(`  ~ ${update.course.code} updated`);
}

async function ensureCourseAndGroup(courseInfo, detail) {
  const credit = detail?.credit ?? 0;
  const institute = detail?.institute || "未知单位";

  let [course] = await sql`SELECT * FROM courses WHERE code = ${courseInfo.courseNumber} AND deleted_at IS NULL`;
  let courseCreated = false;

  if (!course) {
    [course] = await sql`INSERT INTO courses (name, institute, credit, code, scores, comment_count, created_at, updated_at)
      VALUES (${courseInfo.name_}, ${institute}, ${credit}, ${courseInfo.courseNumber}, ${[0, 0, 0, 0]}, 0, NOW(), NOW()) RETURNING *`;
    courseCreated = true;
  }

  const { formalTeachers, useAssistantFallback, useOtherFallback } = classifySectionTeachers(
    courseInfo.teacher || [],
    courseInfo.teacher_names || [],
  );

  const teacherIds = [];
  if (useAssistantFallback) {
    teacherIds.push(TEACHER_ASSISTANT_ID);
  } else if (useOtherFallback) {
    teacherIds.push(TEACHER_OTHER_ID);
  } else {
    for (const ft of formalTeachers) {
      if (!ft.name && !ft.uni_id) continue;
      const teacher = await findOrCreateTeacher(ft.uni_id || 0, ft.name, institute);
      const tid = Number(teacher.id);
      if (Number.isFinite(tid)) teacherIds.push(tid);
    }
    if (teacherIds.length === 0) teacherIds.push(TEACHER_OTHER_ID);
  }

  const existingGroups = await sql`
    SELECT cg.id, array_agg(cgt.teacher_id ORDER BY cgt.teacher_id) as teacher_ids
    FROM course_groups cg
    INNER JOIN coursegroup_teachers cgt ON cg.id = cgt.course_group_id
    WHERE cg.course_id = ${course.id} AND cg.deleted_at IS NULL
    GROUP BY cg.id`;

  const sortedIds = uniqueSortedNumbers(teacherIds);
  const existingMatch = existingGroups.find((g) => {
    const existing = uniqueSortedNumbers(g.teacher_ids || []);
    return existing.length === sortedIds.length && existing.every((v, i) => v === sortedIds[i]);
  });

  if (existingMatch) {
    if (courseCreated) console.log(`  + ${courseInfo.courseNumber} ${courseInfo.name_} (course=${course.id})`);
    return { course, groupId: Number(existingMatch.id), courseCreated, groupCreated: false };
  }

  const [group] = await sql`INSERT INTO course_groups (code, course_id, scores, comment_count, created_at, updated_at)
    VALUES ('', ${course.id}, ${[0, 0, 0, 0]}, 0, NOW(), NOW()) RETURNING *`;

  for (const tid of sortedIds) {
    await sql`INSERT INTO coursegroup_teachers (course_group_id, teacher_id) VALUES (${group.id}, ${tid}) ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO course_teachers (course_id, teacher_id) VALUES (${course.id}, ${tid}) ON CONFLICT DO NOTHING`;
  }

  const marker = courseCreated ? "+" : "~";
  console.log(`  ${marker} ${courseInfo.courseNumber} ${courseInfo.name_} (course=${course.id} group=${group.id})`);
  return { course, groupId: Number(group.id), courseCreated, groupCreated: true };
}

async function hasEnrichmentSchema() {
  const rows = await sql`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('course_profiles', 'course_sections', 'elrc_areas')`;
  return rows.length === 3;
}

// ── Entry point ──

export async function importELRC(
  semesterArg,
  { dryRun = false, updateExisting = false, skipTimetable = false } = {},
) {
  const semInfo = parseSemester(semesterArg);
  console.log(`Semester: ${semInfo.fullLabel} (year=${semInfo.year}, term=${semInfo.termNum})`);

  const courses = await fetchCourseList(semInfo, {
    delayMs: 80,
    onPage: (p, total) => process.stdout.write(`\rFetching page ${p}/${total}...`),
  });
  console.log(`\nFetched ${courses.length} sections from ELRC API`);

  if (courses.length === 0) {
    console.log("No courses found. Exiting.");
    return;
  }

  const enrichmentReady = await hasEnrichmentSchema();
  if (!enrichmentReady) {
    console.log("Note: ELRC enrichment tables not detected; will only sync core courses/teachers/groups.");
    console.log("      Run `pnpm cli apply_elrc_schema` to enable profiles, sections & timetables.");
  }

  let areas = [];
  let timetableBySerial = new Map();
  let timetableStats = null;

  if (enrichmentReady && !skipTimetable) {
    console.log("Fetching area_tree & scanning timetable_list...");
    areas = await fetchAreaTree();
    const areaById = new Map(areas.map((a) => [a.area_id, a]));
    const tt = await fetchTimetableForSemester(semInfo, areaById, {
      delayMs: 45,
      onProgress: (i, total, dt) => process.stdout.write(`\r  Scanning timetable ${dt} (${i}/${total})...`),
    });
    console.log("");
    timetableBySerial = tt.bySerial;
    timetableStats = { sections: tt.bySerial.size, matchedSlots: tt.matchedSlots };
  }

  const analysis = await analyzeCourses(courses, semInfo, { updateExisting });
  printPreview(analysis, semInfo, { updateExisting, timetableStats });

  if (dryRun) {
    console.log("Dry run complete. No changes were made.");
    return;
  }

  const actions = [];
  if (analysis.newCourses.length > 0) actions.push(`${analysis.newCourses.length} new courses`);
  if (analysis.teacherSyncCourses.length > 0) actions.push(`${analysis.teacherSyncCourses.length} teacher groups`);
  if (analysis.courseUpdates.length > 0) actions.push(`${analysis.courseUpdates.length} course updates`);
  if (enrichmentReady) actions.push(`${courses.length} ELRC sections/profiles`);

  if (actions.length === 0) {
    console.log("Nothing to apply. Done.");
    return;
  }

  const ok = await confirm(`Apply ${actions.join(", ")}?`);
  if (!ok) {
    console.log("Aborted.");
    return;
  }

  if (enrichmentReady && areas.length > 0) {
    await upsertElrcAreas(sql, areas);
  }

  let updated = 0;
  for (const update of analysis.courseUpdates) {
    try {
      await updateCourseBasics(update);
      updated++;
    } catch (err) {
      console.error(`Error updating ${update.course.code}: ${err.message}`);
    }
  }

  let imported = 0;
  let groupsSynced = 0;
  let sectionsUpserted = 0;
  const detailsByCourseId = new Map(); // courseId -> { course, entries: [{ semester, detail }] }

  for (const courseInfo of courses) {
    try {
      const normSerial = normalizeSerialNumber(courseInfo.serialNumber);
      const detail = normSerial ? analysis.detailBySerial.get(normSerial) || null : null;

      const { course, groupId, courseCreated, groupCreated } = await ensureCourseAndGroup(courseInfo, detail);
      if (courseCreated) imported++;
      if (groupCreated && !courseCreated) groupsSynced++;

      if (enrichmentReady) {
        const courseId = Number(course.id);
        if (!detailsByCourseId.has(courseId)) {
          detailsByCourseId.set(courseId, { course, entries: [] });
        }
        if (detail) {
          detailsByCourseId.get(courseId).entries.push({ semester: semInfo.key, detail });
        }

        const secRecord = buildCourseSectionRecord({
          listItem: courseInfo,
          detail,
          timetableSlots: timetableBySerial.get(normSerial) || [],
          courseId,
          courseGroupId: groupId,
        });
        await upsertCourseSection(sql, secRecord);
        sectionsUpserted++;
      }
    } catch (err) {
      console.error(`Error processing ${courseInfo.serialNumber || courseInfo.courseNumber}: ${err.message}`);
    }
  }

  let profilesUpserted = 0;
  if (enrichmentReady) {
    for (const [courseId, { course, entries }] of detailsByCourseId.entries()) {
      try {
        const profile = buildCourseProfileFromHistory(entries);
        if (profile) {
          await upsertCourseProfile(sql, courseId, profile);
          profilesUpserted++;
        }
        await updateCourseLightweightFields(
          sql,
          course,
          {
            name_en: profile?.name_en ?? null,
            category: profile?.category ?? null,
            class_hour: profile?.class_hour ?? null,
            latest_semester: semInfo.key,
            credit: profile?.credit ?? null,
            institute: profile?.institute ?? null,
          },
          { fixMissingBasics: true },
        );
      } catch (err) {
        console.error(`Error upserting profile for ${course.code}: ${err.message}`);
      }
    }
  }

  console.log(
    `\nFinished: ${imported} courses imported, ${groupsSynced} teacher groups synced, ` +
    `${updated} courses updated, ${profilesUpserted} profiles & ${sectionsUpserted} sections upserted`,
  );
}
