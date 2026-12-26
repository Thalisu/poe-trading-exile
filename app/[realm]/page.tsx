import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { realmSchema, type Realm } from "@/lib/economy/types";
import type { AddressParams } from "@/lib/ranking/address";
import { REALM_LABELS } from "../_ranking/format";
import { RankingScreen } from "../_ranking/ranking-screen";
import { RankingSkeleton } from "../_ranking/ranking-skeleton";
import "../page.css";

export async function generateStaticParams(): Promise<{ realm: Realm }[]> {
  return realmSchema.options.map((realm) => ({ realm }));
}

export async function generateMetadata(props: {
  params: Promise<{ realm: string }>;
}): Promise<Metadata> {
  const realm = realmSchema.safeParse((await props.params).realm);
  if (!realm.success) notFound();

  return { title: `Exchange · ${REALM_LABELS[realm.data]}` };
}

export default async function Page(props: {
  params: Promise<{ realm: string }>;
  searchParams: Promise<AddressParams>;
}) {
  const realm = realmSchema.safeParse((await props.params).realm);
  if (!realm.success) notFound();

  return (
    <div className="shell">
      <main className="screen">
        <h1 className="sr-only">Exchange</h1>
        <Suspense
          fallback={<RankingSkeleton market="exchange" realm={realm.data} />}
        >
          <RankingScreen realm={realm.data} searchParams={props.searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
