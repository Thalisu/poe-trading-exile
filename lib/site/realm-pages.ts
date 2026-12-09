import type { Realm } from "@/lib/economy/types";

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

/** The route of one page: "/poe1" for Exchange, "/poe1/stash" for the others. */
export function realmPagePath(ref: RealmPageRef): string {
  return ref.page === "exchange"
    ? `/${ref.realm}`
    : `/${ref.realm}/${ref.page}`;
}
