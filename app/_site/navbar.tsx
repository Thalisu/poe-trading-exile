"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useOptimistic, type TransitionStartFunction } from "react";
import { realmSchema, type Realm } from "@/lib/economy/types";
import {
  readAddress,
  realmSwitchHref,
  type AddressParams,
} from "@/lib/ranking/address";
import {
  navbarLinks,
  notFoundAt,
  pageAtPath,
  realmPagePath,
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

/** The Realm of the page a path opens, or the one its not-found page stands on: PoE 1 for "/poe2/unknown". */
function realmAtPath(pathname: string): Realm {
  return (pageAtPath({ pathname }) ?? notFoundAt({ pathname })).realm;
}

type StartSwitch = { readonly startSwitch: TransitionStartFunction };

/** The wordmark, the Realm's pages and the Realm switch, across the top of every page; a Realm switch navigates inside `startSwitch`. */
export function Navbar({ startSwitch }: StartSwitch) {
  // The path of an address under no known Realm is only read at request time, so the bar alone is prerendered there.
  return (
    <header className="navbar">
      <Suspense>
        <NavbarAtPath startSwitch={startSwitch} />
      </Suspense>
    </header>
  );
}

/** The query is only read at request time, so the prerendered navbar stands at the path's defaults until it arrives. */
function NavbarAtPath({ startSwitch }: StartSwitch) {
  const pathname = usePathname();
  return (
    <Suspense
      fallback={
        <NavbarRow pathname={pathname} params={{}} startSwitch={startSwitch} />
      }
    >
      <NavbarAtAddress pathname={pathname} startSwitch={startSwitch} />
    </Suspense>
  );
}

function NavbarAtAddress(props: StartSwitch & { pathname: string }) {
  const search = useSearchParams();
  const params: AddressParams = Object.fromEntries(
    [...new Set(search.keys())].map((key) => [key, search.getAll(key)]),
  );
  return <NavbarRow {...props} params={params} />;
}

function NavbarRow({
  pathname,
  params,
  startSwitch,
}: StartSwitch & { pathname: string; params: AddressParams }) {
  const router = useRouter();
  const realm = realmAtPath(pathname);
  const page = pageAtPath({ pathname })?.page;
  const [shownRealm, showRealm] = useOptimistic(realm);
  const current =
    page === undefined
      ? undefined
      : samePageIn({ realm: shownRealm, page }).page;

  const links = navbarLinks({ realm: shownRealm, params });
  const home = links.find(({ ref }) => ref.page === "exchange");

  const switchRealm = (next: Realm) =>
    startSwitch(() => {
      showRealm(next);
      router.push(
        realmSwitchHref({
          from: samePageIn({ realm, page: page ?? "exchange" }),
          to: next,
          address: readAddress(params),
        }),
        { scroll: false },
      );
    });

  return (
    <div className="navbar-row">
      <Link
        className="wordmark"
        href={
          home?.href ?? realmPagePath({ realm: shownRealm, page: "exchange" })
        }
      >
        Trading Exile
      </Link>
      <nav aria-label="Pages">
        <ul className="navbar-pages">
          {links.map(({ ref, href }) => (
            <li key={ref.page}>
              <Link
                className="navbar-page"
                href={href}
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
