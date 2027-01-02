import type { Metadata } from "next";
import { connection } from "next/server";

import { getAboutStats } from "@/server/db/queries";
import { getChangelogs } from "@/lib/changelog";
import { parseAvatarUrl, parseHomeUrl } from "@/utils/parseContributorLink";
import contributorsData from "@/assets/contributors.json";
import v1ContributorsData from "@/assets/contributors.old.json";
import sponsorsData from "@/assets/sponsors.json";
import AboutClient, { type ResolvedPerson } from "@/components/about/AboutClient";

export const metadata: Metadata = {
  title: "关于我们 - CourseBench",
  description: "CourseBench — 上科大同学共同书写的多维课程评价社区。",
};

interface RawPerson {
  name: string;
  home: string;
  avatar: string;
  role?: string;
}

function resolvePeople(list: RawPerson[]): ResolvedPerson[] {
  return list.map((p) => ({
    name: p.name,
    role: p.role,
    avatarUrl: parseAvatarUrl(p.avatar),
    homeUrl: parseHomeUrl(p.home),
  }));
}

export default async function AboutPage() {
  await connection();
  const [stats, changelogs] = await Promise.all([
    getAboutStats(),
    getChangelogs(),
  ]);

  const v2Contributors = resolvePeople(contributorsData as RawPerson[]);
  const v1Contributors = resolvePeople(v1ContributorsData as RawPerson[]);
  const rawSponsors = sponsorsData as {
    cooperations: RawPerson[];
    individuals: RawPerson[];
  };
  const cooperationSponsors = resolvePeople(rawSponsors.cooperations ?? []);
  const individualSponsors = resolvePeople(rawSponsors.individuals ?? []);

  return (
    <AboutClient
      stats={stats}
      changelogs={changelogs}
      v2Contributors={v2Contributors}
      v1Contributors={v1Contributors}
      cooperationSponsors={cooperationSponsors}
      individualSponsors={individualSponsors}
    />
  );
}
