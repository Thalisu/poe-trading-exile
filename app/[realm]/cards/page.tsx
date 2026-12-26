import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  readRealmPage,
  realmPageParams,
  type RealmPageRef,
} from "@/lib/site/realm-pages";
import { REALM_LABELS } from "../../_ranking/format";
import "../../_ranking/ranking-screen.css";
import "../../page.css";

export async function generateStaticParams(): Promise<
  Pick<RealmPageRef, "realm">[]
> {
  return realmPageParams({ page: "cards" });
}

export async function generateMetadata(props: {
  params: Promise<{ realm: string }>;
}): Promise<Metadata> {
  const ref = readRealmPage({
    segment: (await props.params).realm,
    page: "cards",
  });
  if (!ref) notFound();

  return { title: `Cards · ${REALM_LABELS[ref.realm]}` };
}

export default async function Page(props: {
  params: Promise<{ realm: string }>;
}): Promise<React.ReactNode> {
  const ref = readRealmPage({
    segment: (await props.params).realm,
    page: "cards",
  });
  if (!ref) notFound();

  return (
    <div className="shell">
      <main className="screen">
        <div className="empty">
          <h1 className="empty-title">Cards</h1>
          <p className="empty-note">This page is a work in progress.</p>
        </div>
      </main>
    </div>
  );
}
