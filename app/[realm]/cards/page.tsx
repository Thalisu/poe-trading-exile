import { notFound } from "next/navigation";
import {
  readRealmPage,
  realmPageParams,
  type RealmPageRef,
} from "@/lib/site/realm-pages";

export async function generateStaticParams(): Promise<
  Pick<RealmPageRef, "realm">[]
> {
  return realmPageParams({ page: "cards" });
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
    <main>
      <h1>Cards</h1>
    </main>
  );
}
