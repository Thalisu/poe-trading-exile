"use client";

import { useState } from "react";
import type { BaseCurrency } from "@/lib/economy/conversion";
import type {
  ComparisonAnswer,
  LeagueComparison,
  Verdict,
} from "@/lib/ranking/contract";
import {
  BASE_LABELS,
  baseUnsyncedNote,
  formatChange,
  formatRate,
  formatAmount,
} from "./format";
import { ItemIcon } from "./item-icon";
import { OverlayChart, type ChartScale } from "./overlay-chart";
import "./segmented.css";
import "./change.css";
import "./overview-panel.css";

export type Compared = Extract<ComparisonAnswer, { kind: "compared" }>;

/** "Rose in 3 of 4 leagues" when other Leagues are compared; "Only {league} selected" when there is nothing to compare with. */
function verdictText(verdict: Verdict): string {
  switch (verdict.kind) {
    case "only":
      return `Only ${verdict.league} selected`;
    case "agreement":
      return `${verdict.direction === "rose" ? "Rose" : "Fell"} in ${verdict.agreeing} of ${verdict.of} leagues`;
  }
}

const SCALES: readonly {
  readonly value: ChartScale;
  readonly label: string;
}[] = [
  { value: "index", label: "Index" },
  { value: "rate", label: "Rate" },
];

/** The comparison of one ranked item across every selected League: verdict, overlay chart with coverage lanes, and facts table. */
export function OverviewPanel(props: {
  comparison: Compared;
  upTo: number;
  base: BaseCurrency;
  busy: boolean;
  onClose: () => void;
}) {
  const { comparison, upTo, base, busy, onClose } = props;
  const [scale, setScale] = useState<ChartScale>("index");
  const { item, verdict, leagues } = comparison;
  return (
    <aside
      className="overview"
      aria-labelledby="overview-title"
      aria-busy={busy}
    >
      <header className="overview-head">
        <div className="overview-heading">
          <ItemIcon name={item.name} image={item.image} />
          <h2 id="overview-title" className="overview-title">
            {item.name}
          </h2>
          <button
            type="button"
            className="overview-close"
            aria-label="Close the overview"
            title="Close (Esc)"
            onClick={onClose}
          >
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d="M2 2l8 8M10 2l-8 8" />
            </svg>
          </button>
        </div>
        <div className="overview-sub">
          <p
            className={`verdict verdict-${verdict.kind === "agreement" ? verdict.direction : "only"}`}
          >
            {verdictText(verdict)}
          </p>
          <fieldset className="segmented overview-scale">
            <legend className="sr-only">Chart scale</legend>
            {SCALES.map((option) => (
              <label key={option.value} className="segment">
                <input
                  type="radio"
                  name="overview-scale"
                  value={option.value}
                  checked={scale === option.value}
                  onChange={() => setScale(option.value)}
                />
                <span>{option.label}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </header>
      <OverlayChart leagues={leagues} upTo={upTo} scale={scale} base={base} />
      <FactsTable leagues={leagues} upTo={upTo} base={base} />
    </aside>
  );
}

const dayZeroFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function standingText(
  standing: Extract<LeagueComparison, { kind: "traded" }>["facts"]["standing"],
): { text: string; hint: string } {
  if (standing.kind === "under-floor")
    return { text: "–", hint: "Under the volume floor" };
  return {
    text: `${standing.table === "risers" ? "▲" : "▼"}${standing.rank}`,
    hint: `Rank ${standing.rank} among the ${standing.table}`,
  };
}

/** One row per selected League: League, Day 0, first data day, first rate, rate on League day N, Change, rank and volume. */
function FactsTable(props: {
  leagues: readonly LeagueComparison[];
  upTo: number;
  base: BaseCurrency;
}) {
  const { leagues, upTo, base } = props;
  const unit = BASE_LABELS[base];
  return (
    <div className="facts-scroll">
      <table className="facts" aria-label="Facts by League">
        <thead>
          <tr>
            <th scope="col">League</th>
            <th scope="col">Day 0</th>
            <th scope="col" className="facts-num">
              First data day
            </th>
            <th
              scope="col"
              className="facts-num"
              title={`Rate in ${unit} on the item's first data point in the Window`}
            >
              First rate
            </th>
            <th
              scope="col"
              className="facts-num"
              title={`Rate in ${unit} on League day ${upTo}, or on the League's last day short of it`}
            >
              Rate on day {upTo}
            </th>
            <th scope="col" className="facts-num">
              Change
            </th>
            <th scope="col" className="facts-num">
              Rank
            </th>
            <th
              scope="col"
              className="facts-num"
              title="Average daily volume over the Window"
            >
              Volume
            </th>
          </tr>
        </thead>
        <tbody>
          {leagues.map((league) => (
            <tr key={league.league}>
              <th scope="row">{league.league}</th>
              {league.kind === "base-unsynced" ? (
                <td className="facts-none" colSpan={7}>
                  {baseUnsyncedNote(base, league.league)}
                </td>
              ) : league.kind === "not-started" ? (
                <td className="facts-none" colSpan={7}>
                  Not started
                </td>
              ) : (
                <>
                  <td className="num">
                    {dayZeroFormat.format(
                      new Date(league.dayZero.slice(0, 10)),
                    )}
                  </td>
                  {league.kind === "not-traded" ? (
                    <td className="facts-none" colSpan={6}>
                      Not traded
                    </td>
                  ) : (
                    <TradedFacts facts={league.facts} upTo={upTo} unit={unit} />
                  )}
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TradedFacts(props: {
  facts: Extract<LeagueComparison, { kind: "traded" }>["facts"];
  upTo: number;
  unit: string;
}) {
  const { facts, upTo, unit } = props;
  const rank = standingText(facts.standing);
  return (
    <>
      <td className="facts-num num">day {facts.first.day}</td>
      <td
        className="facts-num num"
        title={`${formatRate(facts.first.rate)} ${unit}`}
      >
        {formatRate(facts.first.rate)}
      </td>
      <td
        className="facts-num num"
        title={`${formatRate(facts.last.rate)} ${unit} on day ${facts.last.day}`}
      >
        {formatRate(facts.last.rate)}
        {facts.last.day === upTo ? null : (
          <span className="facts-day">day {facts.last.day}</span>
        )}
      </td>
      <td
        className={`facts-num num facts-change ${facts.change < 0 ? "change-fallers" : "change-risers"}`}
      >
        {formatChange(facts.change)}
      </td>
      <td className="facts-num num" title={rank.hint}>
        {rank.text}
      </td>
      <td className="facts-num num">{formatAmount(facts.volume)}</td>
    </>
  );
}
