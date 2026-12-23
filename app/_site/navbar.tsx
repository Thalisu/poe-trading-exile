"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useOptimistic, type TransitionStartFunction } from "react";
import { realmSchema, type Realm } from "@/lib/economy/types";
import {
  pageAtPath,
  realmPagePath,
  realmPages,
  samePageIn,
  type RealmPage,
} from "@/lib/site/realm-pages";
import { REALM_LABELS } from "../_ranking/format";
import { Segmented } from "../_ranking/segmented";
import "./navbar.css";

const PAGE_LABELS: { readonly [P in RealmPage]: string } = {
  exchange: "Exchange",
  stash: "Stash",
  cards: "Cards",
};

/** The Realm a path is under; an address under no Realm (a not-found one) reads as PoE 1. */
function realmAtPath(pathname: string): Realm {
  return realmSchema.catch("poe1").parse(pathname.split("/")[1]);
}

/** The wordmark, the Realm's pages and the Realm switch, across the top of every page; a Realm switch navigates inside `startSwitch`. */
export function Navbar(props: { startSwitch: TransitionStartFunction }) {
  // The path of an address under no known Realm is only read at request time, so the bar alone is prerendered there.
  return (
    <header className="navbar">
      <Suspense>
        <NavbarContent startSwitch={props.startSwitch} />
      </Suspense>
    </header>
  );
}

function NavbarContent({
  startSwitch,
}: {
  startSwitch: TransitionStartFunction;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const realm = realmAtPath(pathname);
  const current = pageAtPath({ pathname })?.page;

  const [shownRealm, showRealm] = useOptimistic(realm);

  const switchRealm = (next: Realm) =>
    startSwitch(() => {
      showRealm(next);
      router.push(
        realmPagePath(samePageIn({ realm: next, page: current ?? "exchange" })),
        { scroll: false },
      );
    });

  return (
    <div className="navbar-row">
      <Link
        className="wordmark"
        href={realmPagePath({ realm, page: "exchange" })}
      >
        Trading Exile
      </Link>
      <nav aria-label="Pages">
        <ul className="navbar-pages">
          {realmPages({ realm }).map((ref) => (
            <li key={ref.page}>
              <Link
                className="navbar-page"
                href={realmPagePath(ref)}
                aria-current={ref.page === current ? "page" : undefined}
              >
                {PAGE_LABELS[ref.page]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Segmented
        legend="Realm"
        legendHidden
        name="realm"
        options={realmSchema.options.map((value) => ({
          value,
          label: REALM_LABELS[value],
        }))}
        value={shownRealm}
        onChange={switchRealm}
      />
    </div>
  );
}
