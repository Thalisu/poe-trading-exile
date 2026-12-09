import { notFound } from "next/navigation";
import { Suspense } from "react";
import { realmSchema, type Realm } from "@/lib/economy/types";
import type { AddressParams } from "@/lib/ranking/address";
import { RankingScreen } from "../_ranking/ranking-screen";
import { RankingSkeleton } from "../_ranking/ranking-skeleton";
import "../page.css";

export async function generateStaticParams(): Promise<{ realm: Realm }[]> {
  return realmSchema.options.map((realm) => ({ realm }));
}

export default async function Page(props: {
  params: Promise<{ realm: string }>;
  searchParams: Promise<AddressParams>;
}) {
  const realm = realmSchema.safeParse((await props.params).realm);
  if (!realm.success) notFound();

  return (
    <div className="shell">
      <header className="masthead">
        <h1 className="wordmark">Trading Exile</h1>
        <p className="masthead-note">
          Change from each league&rsquo;s Day 0, ranked
        </p>
      </header>
      <main className="screen">
        <Suspense fallback={<RankingSkeleton />}>
          <RankingScreen realm={realm.data} searchParams={props.searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
