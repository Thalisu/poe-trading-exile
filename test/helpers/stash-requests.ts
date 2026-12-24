import { type StashTypeEconomy } from "@/test/factories/stash";
import { type ServedRequest } from "@/test/mocks/poe-ninja";

export const listedItems = (stash: Record<string, StashTypeEconomy>) =>
  Object.entries(stash)
    .flatMap(([listedType, { overview }]) =>
      overview.lines.map(({ id }) => `${listedType} ${id}`),
    )
    .sort();

export const itemsAskedFor = (requests: readonly ServedRequest[]) =>
  requests
    .map(({ url }) => new URL(url))
    .filter(({ pathname }) => pathname.endsWith("/stash/current/item/history"))
    .map(
      ({ searchParams }) =>
        `${searchParams.get("type")} ${searchParams.get("id")}`,
    )
    .sort();
