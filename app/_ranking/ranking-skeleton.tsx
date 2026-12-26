import type { CSSProperties } from "react";
import { REALM_TYPES, STASH_TYPES } from "@/lib/economy/realms";
import type { Realm } from "@/lib/economy/types";
import { BASE_LABELS, typeLabel } from "./format";
import { MARKET_COPY, type PageSelection } from "./market";
import "./controls-bar.css";
import "./item-icon.css";
import "./rank-by-tabs.css";
import "./rank-chip.css";
import "./ranking-table.css";
import "./segmented.css";
import "./ranking-skeleton.css";

/** Enough rows to run past the bottom of a tall desktop screen, as a real ranking does. */
const ROWS = 24;

const NAME_WIDTHS = [6.5, 7.5, 9.5, 6, 6.25, 5.5, 8.25, 8] as const;

/**
 * The ranking page before its ranking is read, for the default selection: two Leagues, no overview open. It wears the
 * page's own classes, so each part stands where the real one lands, and names only what holds whatever the address
 * selects; the rest are bars.
 */
export function RankingSkeleton(props: {
  market: PageSelection["market"];
  realm: Realm;
}) {
  const { market, realm } = props;
  return (
    <div
      className="skeleton"
      role="status"
      aria-busy="true"
      aria-label="Loading the ranking"
    >
      <div className="skeleton-page" aria-hidden="true">
        <SkeletonControls market={market} realm={realm} />
        <div className="tabs-row">
          <span className="tabs-label">Rank by</span>
          <div className="tabs">
            <span className="tab">
              <Bar width={14.5} />
            </span>
            <span className="tab">
              <Bar width={8} />
            </span>
          </div>
        </div>
        <div className="tables">
          <SkeletonTable market={market} table="risers" title="Risers" />
          <SkeletonTable market={market} table="fallers" title="Fallers" />
        </div>
      </div>
    </div>
  );
}

/** A stand-in for text, `width` rem wide; its wrapper keeps the line box, so the line is as tall as the text's own. */
function Bar({ width }: { width: number }) {
  return (
    <span>
      <span
        className="skeleton-bar"
        style={{ "--bar": `${width}rem` } as CSSProperties}
      />
    </span>
  );
}

function SkeletonControls(props: {
  market: PageSelection["market"];
  realm: Realm;
}) {
  const { market, realm } = props;
  const types = (market === "stash" ? STASH_TYPES : REALM_TYPES)[realm];
  return (
    <div className="controls">
      <fieldset className="control">
        <legend className="control-label">Base currency</legend>
        <div className="segmented">
          {Object.values(BASE_LABELS).map((label) => (
            <span key={label} className="segment">
              <span>{label}</span>
            </span>
          ))}
        </div>
      </fieldset>
      <div className="control">
        <span className="control-label">Type</span>
        {/* A select is as wide as its longest option, so the options size it here as they do on the page. */}
        <select className="select skeleton-type" disabled>
          {types.map((type) => (
            <option key={type}>{typeLabel(type)}</option>
          ))}
        </select>
      </div>
      <div className="control">
        <span className="control-label">Leagues</span>
        <span className="select skeleton-leagues" />
      </div>
      <div className="control">
        <span className="control-label">Window</span>
        <span className="up-to-field">
          <span>Up to day</span>
          <span className="number" />
        </span>
      </div>
      <div className="control switch">
        <span className="switch-track" />
        <span>{MARKET_COPY[market].floorSwitch}</span>
      </div>
    </div>
  );
}

function SkeletonTable(props: {
  market: PageSelection["market"];
  table: "risers" | "fallers";
  title: string;
}) {
  const { market, table, title } = props;
  return (
    <div className={`ranking ranking-${table}`}>
      <div className="ranking-head">
        <span className="ranking-title">{title}</span>
        <span className="ranking-count">
          <Bar width={3} />
        </span>
      </div>
      <div className="rows-scroll">
        <table className="rows">
          <thead>
            <tr>
              <th className="col-rank">#</th>
              <th className="col-item">Item</th>
              <th className="col-change">Change</th>
              <th className="col-amount">{MARKET_COPY[market].amount}</th>
              <th className="col-spark">
                <Bar width={2.75} />
              </th>
              <th className="col-chip">
                <Bar width={3.25} />
              </th>
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: ROWS }, (_, index) => (
              <tr key={index}>
                <td className="col-rank">
                  <Bar width={1} />
                </td>
                <th className="col-item">
                  <span className="item">
                    <span className="item-icon skeleton-icon" />
                    <span className="item-name">
                      <Bar width={NAME_WIDTHS[index % NAME_WIDTHS.length]} />
                    </span>
                  </span>
                </th>
                <td className="col-change">
                  <Bar width={3.375} />
                </td>
                <td className="col-amount">
                  <Bar width={2.25} />
                </td>
                <td className="col-spark">
                  <span className="skeleton-spark" />
                </td>
                <td className="col-chip">
                  <span className="chip skeleton-chip" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
