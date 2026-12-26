import type { CSSProperties } from "react";
import type { BaseCurrency } from "@/lib/economy/conversion";
import {
  BASE_LABELS,
  baseUnsyncedNote,
  formatRate,
  noDataHint,
} from "./format";
import {
  MARKET_COPY,
  type AnyLeagueComparison,
  type PageSelection,
} from "./market";
import { reachLabel } from "./rank-chip";
import "./overlay-chart.css";

export type ChartScale = "index" | "rate";

const WIDTH = 600;
const HEIGHT = 200;

type Plotted = { readonly day: number; readonly value: number };

type Traded = Extract<AnyLeagueComparison, { kind: "traded" }>;

function valueOf(point: Traded, scale: ChartScale): Plotted[] {
  return point.series.flatMap((entry) =>
    entry.kind === "rate"
      ? [
          {
            day: entry.day as number,
            value:
              scale === "index"
                ? (entry.index as number)
                : (entry.rate as number),
          },
        ]
      : [],
  );
}

/** Three to five round ticks spanning [low, high]. */
function ticksOf(low: number, high: number): number[] {
  const span = high - low || Math.abs(high) || 1;
  const raw = span / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10]
      .map((factor) => factor * magnitude)
      .find((candidate) => candidate >= raw) ?? raw;
  const first = Math.ceil(low / step) * step;
  const ticks: number[] = [];
  for (let tick = first; tick <= high + step * 1e-9; tick += step)
    ticks.push(Number(tick.toPrecision(12)));
  return ticks;
}

/** Splits a series at its "no data" days, so a gap is drawn as a gap and never bridged. */
function runsOf(series: Traded): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  for (const entry of series.series) {
    if (entry.kind === "rate") run.push(entry.day);
    else if (run.length > 0) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

/**
 * Every selected League's line on one League-day axis, Day 0 at the left edge and day N at the right, with a coverage lane
 * per League under it on the same axis. "Index" lines every League up at 100 on its first data point; "Rate" draws the real rate.
 */
export function OverlayChart(props: {
  market: PageSelection["market"];
  leagues: readonly AnyLeagueComparison[];
  upTo: number;
  scale: ChartScale;
  base: BaseCurrency;
}) {
  const { market, leagues, upTo, scale, base } = props;
  const traded = leagues.flatMap((league, order) =>
    league.kind === "traded"
      ? [{ league, order, points: valueOf(league, scale) }]
      : [],
  );
  const values = traded.flatMap(({ points }) =>
    points.map(({ value }) => value),
  );
  if (scale === "index") values.push(100);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low || Math.abs(high) || 1) * 0.08;
  const bottom = scale === "index" ? low - pad : Math.max(0, low - pad);
  const top = high + pad;
  const x = (day: number) => (upTo === 0 ? 0 : day / upTo);
  const y = (value: number) =>
    top === bottom ? 0.5 : 1 - (value - bottom) / (top - bottom);
  const ticks = ticksOf(bottom, top).filter(
    (tick) => tick >= bottom && tick <= top,
  );
  const dayStep = upTo <= 12 ? 1 : Math.ceil(upTo / 8);
  const days = Array.from(
    { length: Math.floor(upTo / dayStep) + 1 },
    (_, index) => index * dayStep,
  );
  const tickLabel = (value: number) =>
    scale === "index" ? String(Math.round(value)) : formatRate(value);
  const unit =
    scale === "index"
      ? "Index, 100 on the first data point"
      : `Rate in ${BASE_LABELS[base]}`;

  return (
    <figure className="chart" aria-label={`${unit}, League day 0 to ${upTo}`}>
      <figcaption className="chart-unit">{unit}</figcaption>
      <div className="chart-ticks" aria-hidden="true">
        {ticks.map((tick) => (
          <span
            key={tick}
            className="chart-tick"
            style={{ top: `${y(tick) * 100}%` }}
          >
            {tickLabel(tick)}
          </span>
        ))}
      </div>
      <div className="chart-plot">
        <svg
          className="chart-svg"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {ticks.map((tick) => (
            <line
              key={tick}
              className={
                scale === "index" && tick === 100
                  ? "chart-grid chart-grid-base"
                  : "chart-grid"
              }
              x1={0}
              x2={WIDTH}
              y1={y(tick) * HEIGHT}
              y2={y(tick) * HEIGHT}
            />
          ))}
          {traded.map(({ league, order, points }) => {
            const byDay = new Map(
              points.map((point) => [point.day, point.value]),
            );
            const d = runsOf(league)
              .map((run) =>
                run
                  .map(
                    (day, index) =>
                      `${index === 0 ? "M" : "L"}${(x(day) * WIDTH).toFixed(1)},${(y(byDay.get(day) ?? 0) * HEIGHT).toFixed(1)}`,
                  )
                  .join(" "),
              )
              .join(" ");
            return (
              <path
                key={league.league}
                className={`chart-line series-${order % 6}`}
                d={d}
              />
            );
          })}
        </svg>
        <div className="chart-overlay" aria-hidden="true">
          {traded.map(({ league, order, points }) => {
            const last = points.at(-1);
            if (last === undefined) return null;
            const style: CSSProperties = {
              left: `${x(last.day) * 100}%`,
              top: `${y(last.value) * 100}%`,
            };
            return (
              <span
                key={league.league}
                className={`chart-end series-${order % 6}`}
                style={style}
              />
            );
          })}
        </div>
      </div>
      <div className="chart-days" aria-hidden="true">
        {days.map((day) => (
          <span
            key={day}
            className="chart-day"
            style={{ left: `${x(day) * 100}%` }}
          >
            {day}
          </span>
        ))}
      </div>
      <CoverageLanes
        market={market}
        leagues={leagues}
        upTo={upTo}
        scale={scale}
        base={base}
      />
    </figure>
  );
}

function CoverageLanes(props: {
  market: PageSelection["market"];
  leagues: readonly AnyLeagueComparison[];
  upTo: number;
  scale: ChartScale;
  base: BaseCurrency;
}) {
  const { market, leagues, upTo, scale, base } = props;
  return (
    <ul className="lanes" aria-label="Coverage by League">
      {leagues.map((league, order) => (
        <li key={league.league} className="lane">
          <span className="lane-name">
            <span
              className={`lane-swatch series-${order % 6}`}
              aria-hidden="true"
            />
            {league.league}
          </span>
          <LaneTrack
            market={market}
            league={league}
            order={order % 6}
            upTo={upTo}
            base={base}
          />
          <LaneValue league={league} scale={scale} base={base} />
        </li>
      ))}
    </ul>
  );
}

/** Where the League's line ends, in the chart's scale: its Index, or its real rate in the Base currency. */
function LaneValue(props: {
  league: AnyLeagueComparison;
  scale: ChartScale;
  base: BaseCurrency;
}) {
  const { league, scale, base } = props;
  if (league.kind !== "traded") return <span className="lane-value" />;
  const last = valueOf(league, scale).at(-1);
  if (last === undefined) return <span className="lane-value" />;
  const text =
    scale === "index" ? String(Math.round(last.value)) : formatRate(last.value);
  const label =
    scale === "index"
      ? `Index ${text} on day ${last.day}`
      : `${text} ${BASE_LABELS[base]} on day ${last.day}`;
  return (
    <span className="lane-value num" title={label}>
      {text}
    </span>
  );
}

/**
 * The days the League has the item, on the chart's axis: "no data" before a late item's first point, a gap where a day is
 * missing, and an end at a short League's last day marked "day {last} of {N}". A League without the item says so in its lane.
 */
function LaneTrack(props: {
  market: PageSelection["market"];
  league: AnyLeagueComparison;
  order: number;
  upTo: number;
  base: BaseCurrency;
}) {
  const { market, league, order, upTo, base } = props;
  const share = (day: number) => (upTo === 0 ? 0 : day / upTo);
  const x = (day: number) => `${share(day) * 100}%`;
  switch (league.kind) {
    case "base-unsynced":
      return (
        <span className="lane-track lane-empty">
          <span
            className="lane-note"
            title={baseUnsyncedNote(base, league.league)}
          >
            {baseUnsyncedNote(base, league.league)}
          </span>
        </span>
      );
    case "not-traded":
      return (
        <span className="lane-track lane-empty">
          <span className="lane-note">{MARKET_COPY[market].absent}</span>
        </span>
      );
    case "not-started":
      return (
        <span className="lane-track lane-empty">
          <span className="lane-note">Not started</span>
        </span>
      );
    case "traded": {
      const cap = reachLabel(league.reach);
      const end = league.reach.kind === "capped" ? league.reach.last : upTo;
      return (
        <span className="lane-track">
          {league.start.kind === "late" ? (
            <span
              className="lane-gap"
              title={noDataHint(league.start.first)}
              style={{ left: 0, width: x(league.start.first) }}
            >
              <span className="lane-note">no data</span>
            </span>
          ) : null}
          {runsOf(league).map((run) => {
            const first = run[0] ?? 0;
            const last = run.at(-1) ?? first;
            return (
              <span
                key={first}
                className={`lane-run series-${order}`}
                style={{
                  left: x(first),
                  width: `calc(${x(last)} - ${x(first)})`,
                }}
              />
            );
          })}
          {cap === null ? null : (
            <>
              <span className="lane-after" style={{ left: x(end), right: 0 }} />
              <span
                className={
                  share(end) > 0.6
                    ? "lane-note lane-cap lane-cap-before"
                    : "lane-note lane-cap"
                }
                style={{ left: x(end) }}
              >
                {cap}
              </span>
            </>
          )}
        </span>
      );
    }
  }
}
