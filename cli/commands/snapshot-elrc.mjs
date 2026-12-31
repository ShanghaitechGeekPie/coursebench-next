import { mkdirSync, existsSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import {
  parseSemester,
  compareSemester,
  normalizeSerialNumber,
  fetchAreaTree,
  fetchCourseList,
  fetchCourseDetailFrom,
  normalizeCourseDetail,
  fetchTimetableForSemester,
  sleep,
} from "../lib/elrc.mjs";

function writeJsonAtomic(filePath, data) {
  writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

function readJsonIfExists(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}

/**
 * Captures an offline JSON snapshot of ELRC public metadata (zero DB writes).
 * Resumable via `--resume`: already-fetched detail entries are skipped.
 */
export async function snapshotElrc({
  outDir = "./elrc-snapshot",
  semestersArg = "all",
  detailsFrom = "2015-2016-1",
  timetableSemester = null,
  skipDetails = false,
  resume = false,
  delayMs = 60,
  concurrency = 4,
} = {}) {
  const absOut = resolve(outDir);
  const detailsDir = join(absOut, "details");
  mkdirSync(detailsDir, { recursive: true });

  console.log(`ELRC Snapshot -> ${absOut}`);

  // 1. Area tree
  const areaPath = join(absOut, "area_tree.json");
  let areas = resume ? readJsonIfExists(areaPath) : null;
  if (!areas) {
    console.log("[1/4] Fetching area_tree...");
    areas = await fetchAreaTree();
    writeJsonAtomic(areaPath, areas);
  }
  const areaById = new Map(areas.map((a) => [a.area_id, a]));
  console.log(`  area_tree: ${areas.length} nodes`);

  // 2. Course list
  const listPath = join(absOut, "course_list.json");
  let courseList = resume ? readJsonIfExists(listPath) : null;
  if (!courseList) {
    console.log("[2/4] Fetching course list...");
    if (semestersArg === "all") {
      courseList = await fetchCourseList(null, {
        delayMs: 80,
        onPage: (p, total) => process.stdout.write(`\r  Fetching all courses page ${p}/${total}...`),
      });
      console.log("");
    } else {
      courseList = [];
      const semKeys = semestersArg.split(",").map((s) => s.trim()).filter(Boolean);
      for (const sk of semKeys) {
        const semInfo = parseSemester(sk);
        const items = await fetchCourseList(semInfo, {
          delayMs: 80,
          onPage: (p, total) => process.stdout.write(`\r  Fetching ${sk} page ${p}/${total}...`),
        });
        console.log(` (${items.length} sections)`);
        courseList.push(...items);
      }
    }
    writeJsonAtomic(listPath, courseList);
  }

  // Group sections by semester
  const bySemester = new Map();
  for (const item of courseList) {
    const sem = item.semester_show_name || item.semester_teaching_courses;
    if (!sem || !/^\d{4}-\d{4}-[123]$/.test(sem)) continue;
    if (!bySemester.has(sem)) bySemester.set(sem, []);
    bySemester.get(sem).push(item);
  }
  const allSemesters = [...bySemester.keys()].sort(compareSemester);
  console.log(`  course_list: ${courseList.length} sections across ${allSemesters.length} semesters (${allSemesters[0] || "none"} .. ${allSemesters[allSemesters.length - 1] || "none"})`);

  // 3. Timetable for active semester (default: latest semester in list)
  const targetTimetableSem = timetableSemester || allSemesters[allSemesters.length - 1] || null;
  let timetableMeta = null;
  if (targetTimetableSem) {
    const ttPath = join(absOut, `timetable_${targetTimetableSem}.json`);
    let ttObj = resume ? readJsonIfExists(ttPath) : null;
    if (!ttObj) {
      console.log(`[3/4] Scanning timetable_list for ${targetTimetableSem}...`);
      const semInfo = parseSemester(targetTimetableSem);
      const { bySerial, scannedDays, matchedSlots } = await fetchTimetableForSemester(semInfo, areaById, {
        delayMs: 45,
        onProgress: (i, total, dt) => process.stdout.write(`\r  Scanning ${dt} (${i}/${total})...`),
      });
      console.log("");
      ttObj = {
        semester: targetTimetableSem,
        captured_at: new Date().toISOString(),
        scanned_days: scannedDays,
        sections_with_slots: bySerial.size,
        total_slots: matchedSlots,
        by_serial: Object.fromEntries(bySerial.entries()),
      };
      writeJsonAtomic(ttPath, ttObj);
    }
    timetableMeta = {
      semester: targetTimetableSem,
      sections_with_slots: ttObj.sections_with_slots,
      total_slots: ttObj.total_slots,
    };
    console.log(`  timetable(${targetTimetableSem}): ${ttObj.sections_with_slots} sections, ${ttObj.total_slots} slots`);
  }

  // 4. Per-semester bksCourse/yjsCourse raw details
  let totalDetailsFetched = 0;
  let totalDetailsMatched = 0;

  if (!skipDetails) {
    const detailSemesters = allSemesters.filter((s) => !detailsFrom || compareSemester(s, detailsFrom) >= 0);
    const workers = Math.max(1, Math.min(8, Number(concurrency) || 4));
    console.log(`[4/4] Fetching bksCourse/yjsCourse details for ${detailSemesters.length} semesters (from ${detailsFrom}, concurrency=${workers})...`);

    for (let sIdx = 0; sIdx < detailSemesters.length; sIdx++) {
      const sem = detailSemesters[sIdx];
      const semInfo = parseSemester(sem);
      const items = bySemester.get(sem) || [];
      const filePath = join(detailsDir, `${sem}.json`);
      const existingMap = (resume ? readJsonIfExists(filePath) : null) || {};

      let dirty = false;
      let semOk = 0;
      let semProcessed = 0;
      const pending = [];

      for (const item of items) {
        const rawSerial = item.serialNumber || "";
        const normSerial = normalizeSerialNumber(rawSerial);
        if (!normSerial) continue;
        if (Object.prototype.hasOwnProperty.call(existingMap, normSerial)) {
          if (existingMap[normSerial]) semOk++;
          semProcessed++;
        } else {
          pending.push({ item, rawSerial, normSerial });
        }
      }

      let cursor = 0;
      async function runWorker() {
        while (true) {
          const idx = cursor++;
          if (idx >= pending.length) break;
          const { item, rawSerial, normSerial } = pending[idx];

          let kind = null;
          let extendMessage = null;
          try {
            const bkExt = await fetchCourseDetailFrom("bksCourse", rawSerial, item.courseNumber, semInfo);
            if (normalizeCourseDetail(bkExt, "bk")) {
              kind = "bk";
              extendMessage = bkExt;
            } else {
              const yjsExt = await fetchCourseDetailFrom("yjsCourse", rawSerial, item.courseNumber, semInfo);
              if (normalizeCourseDetail(yjsExt, "yjs")) {
                kind = "yjs";
                extendMessage = yjsExt;
              }
            }
          } catch {
            // Keep null on unrecoverable error so semester continues cleanly
          }

          existingMap[normSerial] = kind ? { kind, extendMessage } : null;
          totalDetailsFetched++;
          semProcessed++;
          if (kind) {
            semOk++;
            totalDetailsMatched++;
          }
          dirty = true;

          process.stdout.write(`\r  [${sIdx + 1}/${detailSemesters.length}] ${sem} ${semProcessed}/${items.length}: ${normSerial.padEnd(16)}`);

          if (totalDetailsFetched % 50 === 0) {
            writeJsonAtomic(filePath, existingMap);
            dirty = false;
          }
          await sleep(delayMs);
        }
      }

      if (pending.length > 0) {
        await Promise.all(Array.from({ length: Math.min(workers, pending.length) }, () => runWorker()));
      }

      if (dirty || !existsSync(filePath)) {
        writeJsonAtomic(filePath, existingMap);
      }
      console.log(`\r  [${sIdx + 1}/${detailSemesters.length}] ${sem}: ${semOk}/${items.length} details captured`.padEnd(72));
    }
  } else {
    console.log("[4/4] Skipping bksCourse/yjsCourse details (--no-details)");
  }

  const manifest = {
    captured_at: new Date().toISOString(),
    semesters: allSemesters,
    total_sections: courseList.length,
    areas_count: areas.length,
    timetable: timetableMeta,
    details_from: skipDetails ? null : detailsFrom,
    details_fetched_this_run: totalDetailsFetched,
    details_matched_this_run: totalDetailsMatched,
  };
  writeJsonAtomic(join(absOut, "manifest.json"), manifest);

  console.log(`\nSnapshot complete (${totalDetailsMatched}/${totalDetailsFetched} new details matched) -> ${absOut}`);
}
