import { connection } from "next/server";
import type { Metadata } from "next";
import { getRecentCommentsPaginated } from "@/server/db/queries";
import { getUserId } from "@/server/auth/session";
import type { Comment } from "@/types";
import FeedClient from "./FeedClient";

export const metadata: Metadata = {
  title: "漫游 - CourseBench",
  description: "先刷后选，看看大家最近怎么评价课程。",
};

export default async function HomePage() {
  await connection();
  const viewerId = (await getUserId()) ?? 0;
  const firstPage = await getRecentCommentsPaginated(viewerId, 1);

  return (
    <FeedClient
      firstPage={{
        ...firstPage,
        comments: firstPage.comments as Comment[],
      }}
    />
  );
}
