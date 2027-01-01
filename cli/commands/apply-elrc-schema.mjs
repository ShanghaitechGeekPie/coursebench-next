import { readFileSync } from "fs";
import { sql } from "../db.mjs";

const MIGRATION_PATH = new URL("../../drizzle/migrations/0001_elrc_enrichment.sql", import.meta.url);

export async function applyElrcSchema({ dryRun = false } = {}) {
  const migrationSql = readFileSync(MIGRATION_PATH, "utf-8");

  const existingTables = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('course_profiles', 'course_sections', 'elrc_areas')
    ORDER BY table_name`;
  const existingCols = await sql`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'courses'
      AND column_name IN ('name_en', 'category', 'class_hour', 'latest_semester')
    ORDER BY column_name`;

  console.log("Current ELRC schema state:");
  console.log("  Existing new tables:          ", existingTables.map((r) => r.table_name).join(", ") || "(none)");
  console.log("  Existing new courses columns: ", existingCols.map((r) => r.column_name).join(", ") || "(none)");

  if (dryRun) {
    console.log("\n--- SQL to execute (DRY RUN) ---\n");
    console.log(migrationSql);
    console.log("Dry run complete. No changes were made.");
    return;
  }

  console.log("\nApplying 0001_elrc_enrichment.sql...");
  await sql.begin(async (tx) => {
    await tx.unsafe(migrationSql);
  });

  const afterTables = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('course_profiles', 'course_sections', 'elrc_areas')
    ORDER BY table_name`;
  const afterCols = await sql`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'courses'
      AND column_name IN ('name_en', 'category', 'class_hour', 'latest_semester')
    ORDER BY column_name`;

  console.log("Migration applied successfully.");
  console.log("  Verified tables:         ", afterTables.map((r) => r.table_name).join(", "));
  console.log("  Verified courses columns:", afterCols.map((r) => r.column_name).join(", "));
}
