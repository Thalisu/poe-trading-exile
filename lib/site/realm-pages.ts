import { realmSchema, type Realm } from "@/lib/economy/types";
import { readAddress, type AddressParams } from "@/lib/ranking/address";

export type RealmPage = "exchange" | "stash" | "cards";

const REALM_PAGES = {
  poe1: ["exchange", "stash", "cards"],
  poe2: ["exchange", "stash"],
} as const satisfies { [R in Realm]: readonly ["exchange", ...RealmPage[]] };

/** One page that exists in its Realm; `{ realm: "poe2", page: "cards" }` does not type-check. */
export type RealmPageRef = {
  [R in Realm]: {
    readonly realm: R;
    readonly page: (typeof REALM_PAGES)[R][number];
  };
}[Realm];

/** The pages a Realm has, in navbar order. */
export function realmPages({
  realm,
}: {
  realm: Realm;
}): readonly RealmPageRef[] {
  return REALM_PAGES[realm].map((page) => ({ realm, page }) as RealmPageRef);
}

/** One params entry per Realm that has the page, in Realm order, for that page route's generateStaticParams. */
export function realmPageParams({
  page,
}: {
  page: RealmPage;
}): Pick<RealmPageRef, "realm">[] {
  return realmSchema.options
    .filter((realm) => realmPages({ realm }).some((ref) => ref.page === page))
    .map((realm) => ({ realm }));
}

/** The page an untrusted route segment opens, or undefined when the segment is no Realm or its Realm has no such page. */
export function readRealmPage({
  segment,
  page,
}: {
  segment: string;
  page: RealmPage;
}): RealmPageRef | undefined {
  const parsed = realmSchema.safeParse(segment);
  if (!parsed.success) return undefined;
  return realmPages({ realm: parsed.data }).find((ref) => ref.page === page);
}

/** The route of one page: "/poe1" for Exchange, "/poe1/stash" for the others. */
export function realmPagePath(ref: RealmPageRef): string {
  return ref.page === "exchange"
    ? `/${ref.realm}`
    : `/${ref.realm}/${ref.page}`;
}

/** One navbar link: the page it opens and the address it opens it at. */
export type NavbarLink = { readonly ref: RealmPageRef; readonly href: string };

/** One link per page of the Realm, in navbar order, each carrying the Base currency the page pressed from shows and nothing else of its selection. */
export function navbarLinks({
  realm,
  params,
}: {
  realm: Realm;
  params: AddressParams;
}): readonly NavbarLink[] {
  const { base } = readAddress(params);
  return realmPages({ realm }).map((ref) => ({
    ref,
    href: `${realmPagePath(ref)}?base=${base}`,
  }));
}

/** The page a route path is, or undefined when the path is no page of any Realm (a not-found address). */
export function pageAtPath({
  pathname,
}: {
  pathname: string;
}): RealmPageRef | undefined {
  return realmSchema.options
    .flatMap((realm) => realmPages({ realm }))
    .find((ref) => realmPagePath(ref) === pathname);
}

/** Why an address opens no page, and the Realm the site stands on there. */
export type NotFoundAddress =
  | { readonly kind: "no-divination-cards"; readonly realm: "poe2" }
  | { readonly kind: "page-not-found"; readonly realm: "poe1" };

/** What an address that opened no page answers. Total over every pathname: only "/poe2/cards" has a reason of its own, and a path pageAtPath knows but no route serves yet reads as the generic one. For the navbar's Realm, ask pageAtPath first. */
export function notFoundAt({
  pathname,
}: {
  pathname: string;
}): NotFoundAddress {
  return pathname === "/poe2/cards"
    ? { kind: "no-divination-cards", realm: "poe2" }
    : { kind: "page-not-found", realm: "poe1" };
}

/** The given page in `realm`, or that Realm's Exchange page when the Realm does not have it (ADR 0011: no PoE 2 Cards). */
export function samePageIn({
  realm,
  page,
}: {
  realm: Realm;
  page: RealmPage;
}): RealmPageRef {
  switch (realm) {
    case "poe1":
      return { realm, page };
    case "poe2":
      return page === "cards" ? { realm, page: "exchange" } : { realm, page };
    default: {
      const _exhaustive: never = realm;
      return _exhaustive;
    }
  }
}
