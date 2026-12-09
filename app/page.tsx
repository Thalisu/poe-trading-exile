import { Suspense } from "react";
import type { AddressParams } from "@/lib/ranking/address";
import { RankingScreen } from "./_ranking/ranking-screen";
import { RankingSkeleton } from "./_ranking/ranking-skeleton";
import "./page.css";

export default function Page(props: { searchParams: Promise<AddressParams> }) {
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
          <RankingScreen realm="poe1" searchParams={props.searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
