"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  navbarLinks,
  notFoundAt,
  type NotFoundAddress,
} from "@/lib/site/realm-pages";
import { REALM_LABELS } from "../_ranking/format";

const REASONS: { readonly [K in NotFoundAddress["kind"]]: string } = {
  "no-divination-cards": "PoE 2 has no divination cards.",
  "page-not-found": "Page not found.",
};

/** Why the address opens no page, and the way out to its Realm's Exchange page in the Base currency the address holds. */
export function NotFoundReason(): React.ReactNode {
  const { kind, realm } = notFoundAt({ pathname: usePathname() });
  const base = useSearchParams().getAll("base");
  const exchange = navbarLinks({ realm, params: { base } }).find(
    ({ ref }) => ref.page === "exchange",
  );

  return (
    <>
      <h1 className="empty-title">{REASONS[kind]}</h1>
      {exchange && (
        <Link className="empty-action" href={exchange.href}>
          {`Go to ${REALM_LABELS[realm]}'s Exchange page`}
        </Link>
      )}
    </>
  );
}
