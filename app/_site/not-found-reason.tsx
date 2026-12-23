"use client";

import { usePathname } from "next/navigation";
import { notFoundAt, type NotFoundAddress } from "@/lib/site/realm-pages";

const REASONS: { readonly [K in NotFoundAddress["kind"]]: string } = {
  "no-divination-cards": "PoE 2 has no divination cards.",
  "page-not-found": "Page not found.",
};

export function NotFoundReason(): React.ReactNode {
  const { kind } = notFoundAt({ pathname: usePathname() });
  return <h1>{REASONS[kind]}</h1>;
}
