import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { AddressParams } from "@/lib/ranking/address";
import {
  readRealmPage,
  realmPageParams,
  type RealmPageRef,
} from "@/lib/site/realm-pages";
import { RankingSkeleton } from "../../_ranking/ranking-skeleton";
import { StashScreen } from "../../_ranking/stash-screen";
import "../../page.css";

export async function generateStaticParams(): Promise<
  Pick<RealmPageRef, "realm">[]
> {
  return realmPageParams({ page: "stash" });
}

export default async function Page(props: {
  params: Promise<{ realm: string }>;
  searchParams: Promise<AddressParams>;
}): Promise<React.ReactNode> {
  const ref = readRealmPage({
    segment: (await props.params).realm,
    page: "stash",
  });
  if (!ref) notFound();

  return (
    <div className="shell">
      <main className="screen">
        <h1 className="sr-only">Stash</h1>
        <Suspense fallback={<RankingSkeleton />}>
          <StashScreen realm={ref.realm} searchParams={props.searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
