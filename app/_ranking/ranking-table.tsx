import type { BaseCurrency } from "@/lib/economy/conversion";
import type { LeagueName } from "@/lib/economy/types";
import type { LeagueReach, Table } from "@/lib/ranking/contract";
import { BASE_LABELS, formatChange, formatVolume } from "./format";
import { ItemIcon } from "./item-icon";
import type { AnyItemId, AnyRow, PageSelection } from "./market";
import { RankChip } from "./rank-chip";
import { Sparkline } from "./sparkline";
import "./change.css";
import "./ranking-table.css";

const TITLES: { readonly [T in Table]: string } = {
  risers: "Risers",
  fallers: "Fallers",
};

export function RankingTable(props: {
  market: PageSelection["market"];
  table: Table;
  rows: readonly AnyRow[];
  upTo: number;
  others: readonly LeagueName[];
  reaches: readonly LeagueReach[];
  base: BaseCurrency;
  /** The row the overview panel compares, highlighted; none while the panel is closed. */
  selected: AnyItemId | undefined;
  /** The one row Tab reaches across both tables; arrow keys move from there. */
  tabStop: AnyItemId | undefined;
}) {
  const { market, table, rows, upTo, others } = props;
  const { reaches, base, selected, tabStop } = props;
  const reachOf = (league: LeagueName) =>
    reaches.find((entry) => entry.league === league)?.reach;
  const titleId = `${table}-title`;
  return (
    <section className={`ranking ranking-${table}`} aria-labelledby={titleId}>
      <header className="ranking-head">
        <h2 id={titleId} className="ranking-title">
          {TITLES[table]}
        </h2>
        <span className="ranking-count">{rows.length} items</span>
      </header>
      <div className="rows-scroll">
        <table className="rows" aria-labelledby={titleId}>
          <thead>
            <tr>
              <th scope="col" className="col-rank">
                #
              </th>
              <th scope="col" className="col-item">
                Item
              </th>
              <th
                scope="col"
                className="col-change"
                title={`Rate in ${BASE_LABELS[base]} on day ${upTo} over the item's first rate in the Window, minus one`}
              >
                Change
              </th>
              {market === "exchange" ? (
                <th
                  scope="col"
                  className="col-volume"
                  title="Average daily volume over the Window"
                >
                  Volume
                </th>
              ) : null}
              <th
                scope="col"
                className="col-spark"
                title={`Daily rate in ${BASE_LABELS[base]} from Day 0 to League day ${upTo}`}
              >
                Day 0–{upTo}
              </th>
              {others.map((league) => (
                <th
                  key={league}
                  scope="col"
                  className="col-chip"
                  title={`Rank in ${league}`}
                >
                  <span className="chip-head">{league}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.item.itemId}
                className={row.mark.kind === "low" ? "row row-low" : "row"}
                data-item={row.item.itemId}
                aria-selected={row.item.itemId === selected}
                tabIndex={row.item.itemId === tabStop ? 0 : -1}
              >
                <td className="col-rank num">{row.rank}</td>
                <th scope="row" className="col-item">
                  <span className="item">
                    <ItemIcon name={row.item.name} image={row.item.image} />
                    <span className="item-name">{row.item.name}</span>
                    {row.start.kind === "late" ? (
                      <span
                        className="tag tag-late"
                        title={`No data from day 0 to day ${row.start.first - 1}`}
                      >
                        from day {row.start.first}
                      </span>
                    ) : null}
                    {market === "exchange" && row.mark.kind === "low" ? (
                      <span
                        className="tag tag-low"
                        title="Traded under the volume floor over the Window"
                      >
                        low volume
                      </span>
                    ) : null}
                  </span>
                </th>
                <td className={`col-change num change-${table}`}>
                  {formatChange(row.change)}
                </td>
                {"volume" in row ? (
                  <td className="col-volume num">{formatVolume(row.volume)}</td>
                ) : null}
                <td className="col-spark">
                  <Sparkline
                    series={row.series}
                    upTo={upTo}
                    table={table}
                    label={`${row.item.name} rate, day ${row.start.kind === "late" ? row.start.first : 0} to ${upTo}`}
                  />
                </td>
                {row.chips.map((chip) => (
                  <td key={chip.league} className="col-chip">
                    <RankChip
                      chip={chip}
                      reach={reachOf(chip.league)}
                      base={base}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
