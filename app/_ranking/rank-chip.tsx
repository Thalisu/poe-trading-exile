import type { BaseCurrency } from "@/lib/economy/conversion";
import type { RankChip as Chip, Reach } from "@/lib/ranking/contract";
import { baseUnsyncedNote } from "./format";
import { MARKET_COPY, type PageSelection } from "./market";
import "./rank-chip.css";

function tierOf(rank: number): "top" | "near" | "far" {
  if (rank <= 3) return "top";
  if (rank <= 10) return "near";
  return "far";
}

/** "day {last} of {N}" for a League ranked on its last day short of the Window; nothing for one that reaches it. */
export function reachLabel(reach: Reach | undefined): string | null {
  return reach?.kind === "capped" ? `day ${reach.last} of ${reach.of}` : null;
}

/** The item's standing in another selected League: "▲3" third among its risers, "▼12" twelfth among its fallers, "–" unranked there. */
export function RankChip(props: {
  market: PageSelection["market"];
  chip: Chip;
  reach: Reach | undefined;
  base: BaseCurrency;
}) {
  const { chip } = props;
  const copy = MARKET_COPY[props.market];
  const capped = reachLabel(props.reach);
  const reach =
    capped === null ? null : <span className="chip-reach">{capped}</span>;
  switch (chip.kind) {
    case "not-traded":
      return (
        <span
          className="chip chip-none"
          title={`${copy.absent} in ${chip.league}`}
        >
          –{reach}
        </span>
      );
    case "under-floor":
      return (
        <span
          className="chip chip-none"
          title={`${copy.underFloor} in ${chip.league}`}
        >
          –{reach}
        </span>
      );
    case "base-unsynced":
      return (
        <span
          className="chip chip-none"
          title={baseUnsyncedNote(props.base, chip.league)}
        >
          –{reach}
        </span>
      );
  }
  const arrow = chip.table === "risers" ? "▲" : "▼";
  return (
    <span
      className={`chip chip-${chip.table} chip-${tierOf(chip.rank)}`}
      title={`Rank ${chip.rank} among the ${chip.table} in ${chip.league}${capped === null ? "" : `, ranked on ${capped}`}`}
    >
      {arrow}
      {chip.rank}
      {reach}
    </span>
  );
}
