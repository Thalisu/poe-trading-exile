import type { BaseCurrency } from "@/lib/economy/conversion";
import type { EconomyType, StashType } from "@/lib/economy/realms";
import type { LeagueName, Realm } from "@/lib/economy/types";
import type {
  DataAge,
  LeagueItems,
  StashItems,
} from "@/lib/sync-status/contract";

/** The Leagues picker's popover, which the empty ranking opens as well as the controls bar. */
export const LEAGUE_PICKER_ID = "league-picker";

export const REALM_LABELS: { readonly [R in Realm]: string } = {
  poe1: "PoE 1",
  poe2: "PoE 2",
};

export const BASE_LABELS: { readonly [B in BaseCurrency]: string } = {
  divine: "Divine",
  chaos: "Chaos",
  exalted: "Exalted",
};

/** "Exalted Orb history not synced for {league} yet.": why a League cannot be read in that Base currency. */
export function baseUnsyncedNote(
  base: BaseCurrency,
  league: LeagueName,
): string {
  return `${BASE_LABELS[base]} Orb history not synced for ${league} yet.`;
}

/** A type as poe.ninja names it, spaced into words: "DivinationCard" reads "Divination Card". */
export function typeLabel(type: EconomyType | StashType): string {
  return type.replace(/([a-z])([A-Z])/g, "$1 $2");
}

/** "No data from day 0 to day 4": the days an item first seen on `first` has nothing for; one day alone is named by itself. */
export function noDataHint(first: number): string {
  return first === 1
    ? "No data on day 0"
    : `No data from day 0 to day ${first - 1}`;
}

const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  signDisplay: "exceptZero",
  maximumFractionDigits: 0,
});
const smallPercent = new Intl.NumberFormat("en-US", {
  style: "percent",
  signDisplay: "exceptZero",
  maximumFractionDigits: 1,
});

/** A Change as a signed percentage: "+184%", "-37%", "+4.2%" under ten percent, "0%" for none. */
export function formatChange(change: number): string {
  return (Math.abs(change) < 0.1 ? smallPercent : percent).format(change);
}

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** A Volume or a listing count: "9.5", "1.2K". */
export function formatAmount(amount: number): string {
  return compact.format(amount);
}

const rate = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 });

/** A rate in the Base currency, to four significant digits: "0.4213", "1,284". */
export function formatRate(value: number): string {
  return rate.format(value);
}

/** "{done}/{total} items synced" for a League still filling; nothing once every item is synced or before any is found. */
export function progressLabel(items: LeagueItems | StashItems): string | null {
  return items.kind === "filling"
    ? `${items.done}/${items.total} items synced`
    : null;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** "Updated {n} min ago", in hours past 60 minutes and in days past 24 hours; a data age under a minute reads as one minute. */
export function ageLabel(age: DataAge): string | null {
  if (age.kind === "none") return null;
  if (age.ms >= DAY_MS) return `Updated ${Math.floor(age.ms / DAY_MS)} d ago`;
  if (age.ms >= HOUR_MS) return `Updated ${Math.floor(age.ms / HOUR_MS)} h ago`;
  return `Updated ${Math.max(1, Math.floor(age.ms / MINUTE_MS))} min ago`;
}
