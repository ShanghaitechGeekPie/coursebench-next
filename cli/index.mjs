#!/usr/bin/env node
/**
 * CourseBench CLI Tool
 * Usage: node cli/index.mjs <command> [args...]
 *
 * Commands:
 *   set_admin <user_id>                    Set user as admin
 *   unset_admin <user_id>                  Remove admin
 *   set_community_admin <user_id>          Set user as community admin
 *   unset_community_admin <user_id>        Remove community admin
 *   import_elrc <semester> [--dry-run] [--update-existing] [--no-timetable] Import courses from ELRC API
 *   apply_elrc_schema [--dry-run]          Apply incremental ELRC schema migration
 *   snapshot_elrc [options]                Capture offline ELRC snapshot (zero DB writes)
 *   backfill_elrc <snapshot_dir> [options] Backfill existing DB courses from ELRC snapshot
 *   import_teacher <csv_path>              Update teacher info from CSV
 *   import_course <csv_dir>                Import courses from CSV directory
 *   import_teacher_uniid <json_path>       Update teacher UniIDs from JSON
 *   rm_duplicate_group                     Merge duplicate course groups
 *   remove_student_teacher [--dry-run]     Merge student-ID teachers into course assistant
 *   clear_userdata Yes_Confirm             Delete ALL user data (dangerous!)
 *   stats                                  Show database statistics
 *   test_mail <to> [options]                Send a test email
 *   migrate_pg [--dry-run] [--truncate]    Copy Postgres data DATABASE_URL → DATABASE_URL_DEST
 *   migrate_blob                           (warning-only no-op)
 */

const args = process.argv.slice(2);
const command = args[0];

if (!command) {
  console.log(`CourseBench CLI Tool

Commands:
  set_admin <user_id>                 Set user as admin
  unset_admin <user_id>               Remove admin
  set_community_admin <user_id>       Set user as community admin
  unset_community_admin <user_id>     Remove community admin
  import_elrc <semester> [--dry-run] [--update-existing] [--no-timetable] Import from ELRC API (e.g. 2026-2027-1)
  apply_elrc_schema [--dry-run]       Apply incremental ELRC schema migration (0001_elrc_enrichment.sql)
  snapshot_elrc [options]             Capture offline ELRC snapshot (zero DB writes)
    --out <dir>                         Output directory (default: ./elrc-snapshot)
    --semesters <list|all>              Comma-separated semesters or "all" (default: all)
    --details-from <semester>           Fetch bks/yjs details from semester onward (default: 2015-2016-1)
    --timetable <semester>              Semester to scan timetable_list (default: latest)
    --no-details                        Skip bks/yjs detail fetching
    --concurrency <n>                   Detail fetch workers (1-8, default: 4)
    --resume                            Resume interrupted snapshot
  backfill_elrc <snapshot_dir> [opts] Backfill existing DB courses from snapshot
    --dry-run                           Preview only, no DB writes
    --no-fix-basics                     Do not repair 0-credit / 未知单位 courses
    --limit <n>                         Limit to first N matched courses
    --yes                               Skip confirmation prompt
  import_teacher <csv_path>           Update teacher info from CSV
  import_course <csv_dir>             Import courses from CSV directory
  import_teacher_uniid <json_path>    Update teacher UniIDs from JSON
  update_teacher_institute [--dry-run] Update teacher institutes from ELRC
  rm_duplicate_group                  Merge duplicate course groups
  remove_student_teacher [--dry-run]  Merge student-ID teachers into course assistant
  clear_userdata Yes_Confirm          Delete ALL user data (dangerous!)
  stats                               Show database statistics
  test_mail <to> [options]            Send a test email
    --subject <text>                    Custom subject
    --template register|reset           Use built-in template
    --raw <html>                        Custom HTML body
  migrate_pg [--dry-run] [--truncate] Copy Postgres data DATABASE_URL → DATABASE_URL_DEST
  migrate_blob                        (warning-only no-op)
`);
  process.exit(0);
}

try {
  switch (command) {
    case "set_admin":
    case "unset_admin":
    case "set_community_admin":
    case "unset_community_admin": {
      if (!args[1]) { console.error(`Missing <user_id>`); process.exit(1); }
      const { setAdmin, setCommunityAdmin } = await import("./commands/admin.mjs");
      if (command.includes("community")) {
        await setCommunityAdmin(Number(args[1]), !command.startsWith("unset"));
      } else {
        await setAdmin(Number(args[1]), !command.startsWith("unset"));
      }
      break;
    }
    case "import_elrc": {
      if (!args[1]) { console.error("Missing <semester>. e.g. 2026-2027-1"); process.exit(1); }
      const dryRun = args.includes("--dry-run");
      const updateExisting = args.includes("--update-existing") || args.includes("--full");
      const skipTimetable = args.includes("--no-timetable");
      const semester = args.find((a) => a !== "import_elrc" && !a.startsWith("--"));
      const { importELRC } = await import("./commands/import-elrc.mjs");
      await importELRC(semester, { dryRun, updateExisting, skipTimetable });
      break;
    }
    case "apply_elrc_schema": {
      const dryRun = args.includes("--dry-run");
      const { applyElrcSchema } = await import("./commands/apply-elrc-schema.mjs");
      await applyElrcSchema({ dryRun });
      break;
    }
    case "snapshot_elrc": {
      const opts = {
        resume: args.includes("--resume"),
        skipDetails: args.includes("--no-details"),
      };
      for (let i = 1; i < args.length; i++) {
        if (args[i] === "--out" && args[i + 1]) opts.outDir = args[++i];
        else if (args[i] === "--semesters" && args[i + 1]) opts.semestersArg = args[++i];
        else if (args[i] === "--details-from" && args[i + 1]) opts.detailsFrom = args[++i];
        else if (args[i] === "--timetable" && args[i + 1]) opts.timetableSemester = args[++i];
        else if (args[i] === "--concurrency" && args[i + 1]) opts.concurrency = parseInt(args[++i], 10);
      }
      const { snapshotElrc } = await import("./commands/snapshot-elrc.mjs");
      await snapshotElrc(opts);
      break;
    }
    case "backfill_elrc": {
      const snapshotDir = args.find((a, idx) => idx > 0 && !a.startsWith("--") && args[idx - 1] !== "--limit");
      if (!snapshotDir) { console.error("Missing <snapshot_dir>. e.g. ./elrc-snapshot"); process.exit(1); }
      const dryRun = args.includes("--dry-run");
      const fixMissingBasics = !args.includes("--no-fix-basics");
      const yes = args.includes("--yes");
      let limit = 0;
      const limitIdx = args.indexOf("--limit");
      if (limitIdx !== -1 && args[limitIdx + 1]) limit = parseInt(args[limitIdx + 1], 10) || 0;
      const { backfillElrc } = await import("./commands/backfill-elrc.mjs");
      await backfillElrc(snapshotDir, { dryRun, fixMissingBasics, yes, limit });
      break;
    }
    case "import_teacher": {
      if (!args[1]) { console.error("Missing <csv_path>"); process.exit(1); }
      const { importTeacher } = await import("./commands/import-teacher.mjs");
      await importTeacher(args[1]);
      break;
    }
    case "import_course": {
      if (!args[1]) { console.error("Missing <csv_dir>"); process.exit(1); }
      const { importCourse } = await import("./commands/import-course.mjs");
      await importCourse(args[1]);
      break;
    }
    case "import_teacher_uniid": {
      if (!args[1]) { console.error("Missing <json_path>"); process.exit(1); }
      const { importTeacherUniID } = await import("./commands/import-teacher-uniid.mjs");
      await importTeacherUniID(args[1]);
      break;
    }
    case "update_teacher_institute": {
      const dryRun = args.includes("--dry-run");
      const { updateTeacherInstitute } = await import("./commands/update-teacher-institute.mjs");
      await updateTeacherInstitute({ dryRun });
      break;
    }
    case "rm_duplicate_group": {
      const { rmDuplicateGroup } = await import("./commands/rm-duplicate-group.mjs");
      await rmDuplicateGroup();
      break;
    }
    case "remove_student_teacher": {
      const dryRun = args.includes("--dry-run");
      const { removeStudentTeacher } = await import("./commands/remove-student-teacher.mjs");
      await removeStudentTeacher({ dryRun });
      break;
    }
    case "clear_userdata": {
      if (args[1] !== "Yes_Confirm") {
        console.error("Safety check failed. Usage: clear_userdata Yes_Confirm");
        process.exit(1);
      }
      const { clearUserdata } = await import("./commands/clear-userdata.mjs");
      await clearUserdata();
      break;
    }
    case "stats": {
      const { showStats } = await import("./commands/stats.mjs");
      await showStats();
      break;
    }
    case "test_mail": {
      if (!args[1]) { console.error("Missing <to>. e.g. test_mail user@example.com"); process.exit(1); }
      const to = args[1];
      const opts = {};
      for (let i = 2; i < args.length; i++) {
        if (args[i] === "--subject" && args[i + 1]) opts.subject = args[++i];
        else if (args[i] === "--template" && args[i + 1]) opts.template = args[++i];
        else if (args[i] === "--raw" && args[i + 1]) opts.raw = args[++i];
      }
      const { testMail } = await import("./commands/test-mail.mjs");
      await testMail(to, opts);
      break;
    }
    case "migrate_pg": {
      const dryRun = args.includes("--dry-run");
      const truncate = args.includes("--truncate");
      const { migratePg } = await import("./commands/migrate-pg.mjs");
      await migratePg({ dryRun, truncate });
      break;
    }
    case "migrate_blob": {
      const { migrateBlob } = await import("./commands/migrate-blob.mjs");
      await migrateBlob();
      break;
    }
    default:
      console.error(`Unknown command: ${command}`);
      process.exit(1);
  }
} catch (err) {
  console.error("ERROR:", err.message || err);
  process.exit(1);
}

process.exit(0);
