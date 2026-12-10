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
import { REALM_TYPES, type EconomyType } from "@/lib/economy/realms";
import { type LeagueName, leagueDay, type Realm } from "@/lib/economy/types";
import { selectionHref } from "@/lib/ranking/address";
import type { RankingSelection, UpToRange } from "@/lib/ranking/contract";
import {
  applyLeagueChange,
  type SelectionChange,
} from "@/lib/ranking/selection-change";
import {
  BASE_LABELS,
  LEAGUE_PICKER_ID,
  progressLabel,
  REALM_LABELS,
  typeLabel,
} from "./format";
import { useLeagueStatus } from "./sync-status";
import "./segmented.css";
import "./controls-bar.css";

type ShownChange = Exclude<
  SelectionChange,
  { kind: "realm" | "open" | "close" }
>;

/** The selection as the controls show it once `change` lands; only a Realm switch needs the Realm's Leagues and waits for the server. */
function applyShown(
  selection: RankingSelection,
  change: ShownChange,
): RankingSelection {
  switch (change.kind) {
    case "base":
      return { ...selection, query: { ...selection.query, base: change.base } };
    case "type":
      return { ...selection, query: { ...selection.query, type: change.type } };
    case "up-to":
      return {
        ...selection,
        query: { ...selection.query, upTo: change.day },
        askedUpTo: change.day,
      };
    case "low-volume":
      return {
        ...selection,
        query: { ...selection.query, lowVolume: change.lowVolume },
      };
    default:
      return applyLeagueChange({ selection, change });
  }
}

/** Every control writes the selection into the address; the ranking under it reads as busy until the new one arrives. */
export function ControlsBar(props: { selection: RankingSelection }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [realm, setRealm] = useOptimistic(props.selection.query.realm);
  const [selection, show] = useOptimistic(props.selection, applyShown);
  const { base, type } = selection.query;

  const visit = (href: string, optimistic?: () => void) => {
    startTransition(() => {
      optimistic?.();
      router.push(href, { scroll: false });
    });
  };

  const change = (next: ShownChange) =>
    visit(selectionHref({ selection, change: next }), () => show(next));

  return (
    <div
      className="controls"
      role="group"
      aria-label="Ranking controls"
      aria-busy={pending}
    >
      <Segmented
        legend="Realm"
        name="realm"
        options={(["poe1", "poe2"] as const).map((realm) => ({
          value: realm,
          label: REALM_LABELS[realm],
        }))}
        value={realm}
        onChange={(next: Realm) =>
          visit(
            selectionHref({
              selection,
              change: { kind: "realm", realm: next },
            }),
            () => setRealm(next),
          )
        }
      />
      <Segmented
        legend="Base currency"
        name="base"
        options={(["divine", "chaos", "exalted"] as const).map((base) => ({
          value: base,
          label: BASE_LABELS[base],
        }))}
        value={base}
        onChange={(next: BaseCurrency) => change({ kind: "base", base: next })}
      />
      <label className="control">
        <span className="control-label">Type</span>
        <select
          className="select"
          value={type}
          onChange={(event) => {
            const next = event.target.value as EconomyType;
            change({ kind: "type", type: next });
          }}
        >
          {(realm === props.selection.query.realm
            ? selection.types
            : REALM_TYPES[realm]
          ).map((option) => (
            <option key={option} value={option}>
              {typeLabel(option)}
            </option>
          ))}
        </select>
      </label>
      <LeaguePicker
        groups={selection.leagues}
        onToggle={(league, checked) =>
          change({ kind: checked ? "check" : "uncheck", league })
        }
      />
      <UpToDay
        value={selection.query.upTo}
        range={selection.upToRange}
        onCommit={(day) => change({ kind: "up-to", day: leagueDay(day) })}
      />
      <label className="control switch">
        <input
          type="checkbox"
          role="switch"
          checked={selection.query.lowVolume === "shown"}
          onChange={(event) =>
            change({
              kind: "low-volume",
              lowVolume: event.target.checked ? "shown" : "hidden",
            })
          }
        />
        <span className="switch-track" aria-hidden="true" />
        <span>Show low volume</span>
      </label>
    </div>
  );
}

function Segmented<V extends string>(props: {
  legend: string;
  name: string;
  options: readonly { value: V; label: string }[];
  value: V;
  onChange: (value: V) => void;
}) {
  const groupId = useId();
  return (
    <fieldset className="control">
      <legend className="control-label">{props.legend}</legend>
      <div className="segmented">
        {props.options.map((option) => (
          <label key={option.value} className="segment">
            <input
              type="radio"
              name={`${groupId}-${props.name}`}
              value={option.value}
              checked={props.value === option.value}
              onChange={() => props.onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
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
