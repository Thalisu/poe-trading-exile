"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import type { BaseCurrency } from "@/lib/economy/conversion";
import type { EconomyType, StashType } from "@/lib/economy/realms";
import { type LeagueName, leagueDay } from "@/lib/economy/types";
import { selectionHref, stashHref } from "@/lib/ranking/address";
import type {
  RankingQuery,
  RankingSelection,
  UpToRange,
} from "@/lib/ranking/contract";
import {
  applyLeagueChange,
  type SelectionChange,
  type StashSelectionChange,
} from "@/lib/ranking/selection-change";
import type { StashSelection } from "@/lib/ranking/stash-contract";
import {
  BASE_LABELS,
  LEAGUE_PICKER_ID,
  progressLabel,
  typeLabel,
} from "./format";
import { MARKET_COPY } from "./market";
import { Segmented } from "./segmented";
import { useLeagueStatus } from "./sync-status";
import "./controls-bar.css";

type SharedChange = Extract<
  SelectionChange,
  { kind: "base" | "up-to" | "check" | "uncheck" }
>;
type ExchangeChange =
  SharedChange | Extract<SelectionChange, { kind: "type" | "low-volume" }>;
type StashChange =
  | SharedChange
  | Extract<StashSelectionChange, { kind: "type" | "few-listings" }>;

/** What the controls of either ranking page show of its selection. */
type SharedSelection = Pick<
  RankingSelection,
  "leagues" | "upToRange" | "askedUpTo"
> & { readonly query: Pick<RankingQuery, "base" | "leagues" | "upTo"> };

/** The selection as the controls show it once `change` lands. */
function applyShared<S extends SharedSelection>(
  selection: S,
  change: SharedChange,
): S {
  switch (change.kind) {
    case "base":
      return { ...selection, query: { ...selection.query, base: change.base } };
    case "up-to":
      return {
        ...selection,
        query: { ...selection.query, upTo: change.day },
        askedUpTo: change.day,
      };
    default:
      return applyLeagueChange({ selection, change });
  }
}

function applyExchange(
  selection: RankingSelection,
  change: ExchangeChange,
): RankingSelection {
  switch (change.kind) {
    case "type":
      return { ...selection, query: { ...selection.query, type: change.type } };
    case "low-volume":
      return {
        ...selection,
        query: { ...selection.query, lowVolume: change.lowVolume },
      };
    default:
      return applyShared(selection, change);
  }
}

function applyStash(
  selection: StashSelection,
  change: StashChange,
): StashSelection {
  switch (change.kind) {
    case "type":
      return { ...selection, query: { ...selection.query, type: change.type } };
    case "few-listings":
      return {
        ...selection,
        query: { ...selection.query, fewListings: change.fewListings },
      };
    default:
      return applyShared(selection, change);
  }
}

/** Shows a change at once and writes it into the address; `pending` until the page of the new address arrives. */
function useSelectionChange<S, C>(args: {
  selection: S;
  apply: (selection: S, change: C) => S;
  href: (args: { selection: S; change: C }) => string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selection, show] = useOptimistic(args.selection, args.apply);
  const change = (next: C) =>
    startTransition(() => {
      show(next);
      router.push(args.href({ selection, change: next }), { scroll: false });
    });
  return { selection, pending, change };
}

/** The Exchange page's controls. */
export function ControlsBar(props: { selection: RankingSelection }) {
  const { selection, pending, change } = useSelectionChange({
    selection: props.selection,
    apply: applyExchange,
    href: selectionHref,
  });
  return (
    <Controls
      selection={selection}
      busy={pending}
      type={selection.query.type}
      types={selection.types}
      onType={(type) => change({ kind: "type", type })}
      onChange={change}
      floorSwitch={{
        label: MARKET_COPY.exchange.floorSwitch,
        checked: selection.query.lowVolume === "shown",
        onToggle: (checked) =>
          change({
            kind: "low-volume",
            lowVolume: checked ? "shown" : "hidden",
          }),
      }}
    />
  );
}

/** The Stash page's controls: the Exchange page's, over the Realm's stash types and the Listing floor. */
export function StashControlsBar(props: { selection: StashSelection }) {
  const { selection, pending, change } = useSelectionChange({
    selection: props.selection,
    apply: applyStash,
    href: stashHref,
  });
  return (
    <Controls
      selection={selection}
      busy={pending}
      type={selection.query.type}
      types={selection.types}
      onType={(type) => change({ kind: "type", type })}
      onChange={change}
      floorSwitch={{
        label: MARKET_COPY.stash.floorSwitch,
        checked: selection.query.fewListings === "shown",
        onToggle: (checked) =>
          change({
            kind: "few-listings",
            fewListings: checked ? "shown" : "hidden",
          }),
      }}
    />
  );
}

/** Every control writes the selection into the address; the ranking under it reads as busy until the new one arrives. */
function Controls<T extends EconomyType | StashType>(props: {
  selection: SharedSelection;
  busy: boolean;
  type: T;
  types: readonly T[];
  onType: (type: T) => void;
  onChange: (change: SharedChange) => void;
  floorSwitch: {
    label: string;
    checked: boolean;
    onToggle: (checked: boolean) => void;
  };
}) {
  const { selection, busy, type, types, onType, onChange, floorSwitch } = props;
  return (
    <div
      className="controls"
      role="group"
      aria-label="Ranking controls"
      aria-busy={busy}
    >
      <Segmented
        legend="Base currency"
        name="base"
        options={(["divine", "chaos", "exalted"] as const).map((base) => ({
          value: base,
          label: BASE_LABELS[base],
        }))}
        value={selection.query.base}
        onChange={(base: BaseCurrency) => onChange({ kind: "base", base })}
      />
      <label className="control">
        <span className="control-label">Type</span>
        <select
          className="select"
          value={type}
          onChange={(event) => onType(event.target.value as T)}
        >
          {types.map((option) => (
            <option key={option} value={option}>
              {typeLabel(option)}
            </option>
          ))}
        </select>
      </label>
      <LeaguePicker
        groups={selection.leagues}
        onToggle={(league, checked) =>
          onChange({ kind: checked ? "check" : "uncheck", league })
        }
      />
      <UpToDay
        value={selection.query.upTo}
        range={selection.upToRange}
        onCommit={(day) => onChange({ kind: "up-to", day: leagueDay(day) })}
      />
      <label className="control switch">
        <input
          type="checkbox"
          role="switch"
          checked={floorSwitch.checked}
          onChange={(event) => floorSwitch.onToggle(event.target.checked)}
        />
        <span className="switch-track" aria-hidden="true" />
        <span>{floorSwitch.label}</span>
      </label>
    </div>
  );
}

function LeaguePicker(props: {
  groups: RankingSelection["leagues"];
  onToggle: (name: LeagueName, checked: boolean) => void;
}) {
  const { groups, onToggle } = props;
  const leagues = [...groups.current, ...groups.ended];
  const selected = leagues
    .filter((league) => league.checked)
    .map((league) => league.name);
  const summary =
    selected.length === 0
      ? "None selected"
      : selected.length <= 2
        ? selected.join(", ")
        : `${selected.length} selected`;
  return (
    <div className="control">
      <span className="control-label" id="leagues-label">
        Leagues
      </span>
      <button
        type="button"
        className="select picker-button"
        popoverTarget={LEAGUE_PICKER_ID}
        aria-describedby="leagues-label"
      >
        {summary}
      </button>
      <fieldset
        id={LEAGUE_PICKER_ID}
        className="picker"
        popover="auto"
        aria-labelledby="leagues-label"
      >
        {leagues.length === 0 ? (
          <p className="picker-empty">No leagues synced for this realm yet.</p>
        ) : (
          (["current", "ended"] as const).map((standing) => {
            const group = groups[standing];
            if (group.length === 0) return null;
            return (
              <div key={standing} className="picker-group">
                <p className="picker-heading">
                  {standing === "current" ? "Current" : "Ended"}
                </p>
                {group.map((league) => (
                  <LeagueCheck
                    key={league.name}
                    league={league.name}
                    checked={league.checked}
                    onToggle={onToggle}
                  />
                ))}
              </div>
            );
          })
        )}
      </fieldset>
    </div>
  );
}

/** One League of the picker; its sync progress describes the checkbox without joining its name. */
function LeagueCheck(props: {
  league: LeagueName;
  checked: boolean;
  onToggle: (name: LeagueName, checked: boolean) => void;
}) {
  const { league, checked, onToggle } = props;
  const status = useLeagueStatus(league);
  const progress = status === undefined ? null : progressLabel(status.items);
  const noteId = useId();
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        aria-describedby={progress === null ? undefined : noteId}
        onChange={(event) => onToggle(league, event.target.checked)}
      />
      <span>{league}</span>
      {progress === null ? null : (
        <span className="check-note num" id={noteId} aria-hidden="true">
          {progress}
        </span>
      )}
    </label>
  );
}

/** The Window's end, bounded to the longest selected League; a typed day past either bound commits as that bound. */
function UpToDay(props: {
  value: number;
  range: UpToRange;
  onCommit: (value: number) => void;
}) {
  const { value, range, onCommit } = props;
  const [draft, setDraft] = useState(String(value));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(String(value));
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  const commit = (text: string, settled: boolean) => {
    const typed = Number(text);
    if (text.trim() === "" || !Number.isInteger(typed)) {
      if (settled) setDraft(String(value));
      return;
    }
    const day = Math.min(Math.max(typed, range.first), range.last);
    setDraft(String(day));
    if (day !== value) onCommit(day);
  };

  return (
    <label className="control up-to">
      <span className="control-label">Window</span>
      <span className="up-to-field">
        <span>Up to day</span>
        <input
          className="number"
          type="number"
          inputMode="numeric"
          min={range.first}
          max={range.last}
          value={draft}
          onChange={(event) => {
            const text = event.target.value;
            setDraft(text);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => commit(text, false), 450);
          }}
          onBlur={() => {
            clearTimeout(timer.current);
            commit(draft, true);
          }}
        />
      </span>
    </label>
  );
}
