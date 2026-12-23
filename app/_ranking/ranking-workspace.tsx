"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import type { LeagueReach } from "@/lib/ranking/contract";
import {
  overviewHref,
  type AnyComparison,
  type AnyItemId,
  type AnyRow,
  type PageSelection,
} from "./market";
import { OverviewPanel } from "./overview-panel";
import { RankingTable } from "./ranking-table";
import "./overview-panel.css";
import "./ranking-workspace.css";

function rowItem(target: EventTarget | null): AnyItemId | undefined {
  if (!(target instanceof Element)) return undefined;
  const row = target.closest<HTMLElement>("tr[data-item]");
  return (row?.dataset.item as AnyItemId | undefined) ?? undefined;
}

/**
 * Risers and Fallers, and the overview panel of the clicked row beside them. The open item lives in the address, so the
 * panel survives a refresh; the tables stack into a narrower column at once while the comparison loads.
 */
export function RankingWorkspace(props: {
  page: PageSelection;
  risers: readonly AnyRow[];
  fallers: readonly AnyRow[];
  reaches: readonly LeagueReach[];
  comparison: AnyComparison | null;
}) {
  const { page, risers, fallers, reaches, comparison } = props;
  const { query } = page.selection;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useOptimistic<AnyItemId | undefined>(
    comparison?.item.itemId,
  );
  const [last, setLast] = useState<AnyItemId | undefined>(open);
  const tables = useRef<HTMLDivElement>(null);
  const others = query.leagues.kind === "some" ? query.leagues.others : [];
  const tabStop =
    open ?? last ?? risers[0]?.item.itemId ?? fallers[0]?.item.itemId;

  const select = (item: AnyItemId | undefined) => {
    if (item !== undefined) setLast(item);
    startTransition(() => {
      setOpen(item);
      router.push(overviewHref(page, item), { scroll: false });
    });
  };

  /** Closes the panel and hands focus back to the row it compared, so the arrow keys carry on from there. */
  const close = () => {
    if (open === undefined) return;
    tables.current
      ?.querySelector<HTMLElement>(`tr[data-item="${CSS.escape(open)}"]`)
      ?.focus();
    select(undefined);
  };

  const onEscape = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (document.querySelector(":popover-open") !== null) return;
    close();
  });

  useEffect(() => {
    if (open === undefined) return;
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [open]);

  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const item = rowItem(event.target);
    if (item === undefined || item === open) return;
    select(item);
  };

  /** Up and Down walk the visible rows in reading order, Risers then Fallers, and stop at either end; Enter or Space opens the focused row. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const item = rowItem(event.target);
    if (item === undefined) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (item !== open) select(item);
      return;
    }
    const step =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const rows = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("tr[data-item]"),
    ];
    const next =
      rows[rows.findIndex((row) => row.dataset.item === item) + step];
    if (next === undefined) return;
    next.focus();
    select(next.dataset.item as AnyItemId);
  };

  const table = (name: "risers" | "fallers", rows: readonly AnyRow[]) => (
    <RankingTable
      market={page.market}
      table={name}
      rows={rows}
      upTo={query.upTo}
      others={others}
      reaches={reaches}
      base={query.base}
      selected={open}
      tabStop={tabStop}
    />
  );

  return (
    <div
      className={open === undefined ? "workspace" : "workspace workspace-open"}
    >
      <div
        ref={tables}
        className="tables"
        id="ranking-tables"
        role="tabpanel"
        aria-labelledby="rank-by-active"
        onClick={onClick}
        onKeyDown={onKeyDown}
      >
        {table("risers", risers)}
        {table("fallers", fallers)}
      </div>
      {open === undefined ? null : comparison === null ? (
        <aside
          className="overview overview-loading"
          aria-busy="true"
          aria-label="Loading the overview"
        />
      ) : (
        <OverviewPanel
          market={page.market}
          comparison={comparison}
          upTo={query.upTo}
          base={query.base}
          busy={pending && open !== comparison.item.itemId}
          onClose={close}
        />
      )}
    </div>
  );
}
