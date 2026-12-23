import { expect, type Locator, type Page } from "@playwright/test";
import type { Realm } from "@/lib/economy/types";

import { OverviewPanel } from "./overview-panel.page";
import { RankingLayout } from "./ranking-layout.page";
import { escapeRegExp } from "./text";

export type RankingTableTitle = "Risers" | "Fallers";

/** A row the ranking is expected to hold: its item, its Change, and whether its page tags it as under the floor. */
export type ExpectedRow = {
  readonly item: string;
  readonly change: string;
  /** Tagged "low volume", on the Exchange page. */
  readonly lowVolume?: boolean;
  /** Tagged "few listings", on the Stash page; `StashPage.expectSelection` reads it, and holds every other row to no tag. */
  readonly fewListings?: boolean;
};

/** The Leagues an address names, and the one of them its tables are ranked by. */
export type PinnedLeagues = {
  readonly leagues: readonly string[];
  readonly rankBy: string;
};

/** The choices the Exchange and the Stash controls share and the ranking they draw, as `expectSharedSelection` reads them back. */
export type ExpectedSharedSelection = {
  readonly base: string;
  readonly upToDay: number;
  readonly rankBy: string;
  /** Every League checked in the Leagues picker, and no other. */
  readonly leagues: readonly string[];
  /** Only the rows whose name holds this text are read, so items the seed does not own stay out of the lists. */
  readonly itemsMatching: string;
  /** The full lists of rows matching `itemsMatching`, in rank order. */
  readonly risers: readonly ExpectedRow[];
  readonly fallers: readonly ExpectedRow[];
};

/** Every choice of the Exchange page's ranking controls and the ranking they draw, as `expectSelection` reads them back. */
export type ExpectedSelection = ExpectedSharedSelection & {
  readonly lowVolumeShown: boolean;
};

/** The ranking screen, PoE 1's Exchange page at `/poe1`, reached by role only, so the pages `cacheComponents` keeps hidden stay out of reach. */
export class RankingPage {
  /** The Exchange page's own title, the level-1 heading "Exchange" in the `main` landmark, shown whatever Leagues are stored. */
  readonly heading: Locator;
  /** The placeholder shown under the page's title until the ranking has been read; it has no role, so it is reached by its label. */
  readonly skeleton: Locator;
  readonly controls: Locator;
  /** The navbar across the top of every page, the banner landmark holding the pages and the Realm switch. */
  readonly navbar: Locator;
  /** Everything under the navbar, the element around the `main` landmark that carries the busy state of a Realm switch; it has no role, so it is reached by that state. */
  readonly underNavbar: Locator;
  readonly typeSelect: Locator;
  /** The button showing the selected Leagues, which opens the Leagues picker. */
  readonly leaguesButton: Locator;
  readonly upToDay: Locator;
  readonly lowVolumeSwitch: Locator;
  readonly rankByTabs: Locator;
  /** Rows of either table marked selected. */
  readonly selectedRows: Locator;
  /** The button of the new-data notice that re-ranks the tables with the newer data the poll found. */
  readonly showNewDataButton: Locator;
  /** The notice above the tables offering newer data the poll found, the status holding the "Show new data" button. */
  readonly newDataNotice: Locator;
  /** The overview panel comparing the selected item across the selected Leagues. */
  readonly overviewPanel: OverviewPanel;
  /** Where the screen lays out its tables, the overview beside them and the notes above them. */
  readonly layout: RankingLayout;
  /** The note shown in place of the tables when no League is selected. */
  readonly noLeagueSelected: Locator;
  /** The note shown in place of the tables when the Realm has no League stored yet. */
  readonly noLeagueSynced: Locator;

  constructor(private readonly page: Page) {
    this.overviewPanel = new OverviewPanel(page);
    this.layout = new RankingLayout(this);
    this.noLeagueSynced = page
      .getByText(
        "No leagues synced yet. The first sync starts within 8 hours.",
        {
          exact: true,
        },
      )
      .filter({ visible: true });
    this.noLeagueSelected = page
      .getByText("Select a league to see its ranking.", { exact: true })
      .filter({ visible: true });
    this.heading = page
      .getByRole("main")
      .getByRole("heading", { level: 1, name: "Exchange", exact: true });
    this.skeleton = page
      .getByLabel("Loading the ranking", { exact: true })
      .filter({ visible: true });
    this.navbar = page.getByRole("banner");
    this.underNavbar = page
      .locator("[aria-busy]")
      .filter({ has: page.getByRole("main") });
    this.controls = page.getByRole("group", { name: "Ranking controls" });
    this.typeSelect = this.controls.getByRole("combobox", { name: "Type" });
    this.leaguesButton = this.controls.getByRole("button", {
      description: "Leagues",
      exact: true,
    });
    this.upToDay = this.controls.getByRole("spinbutton", { name: "Up to day" });
    this.lowVolumeSwitch = this.controls.getByRole("switch", {
      name: "Show low volume",
    });
    this.rankByTabs = page.getByRole("tablist", { name: "Rank by" });
    this.selectedRows = page
      .getByRole("table")
      .getByRole("row", { selected: true });
    this.showNewDataButton = page.getByRole("button", {
      name: "Show new data",
      exact: true,
    });
    this.newDataNotice = page
      .getByRole("status")
      .filter({ has: this.showNewDataButton });
  }

  /**
   * Opens PoE 1's Exchange page with no query string, in its default state; with `selection`, pinned to those Leagues ranked
   * by `rankBy`. `path` opens another ranking page the same way.
   */
  async goto(
    selection?: PinnedLeagues,
    path: "/poe1" | "/poe1/stash" | "/poe2" = "/poe1",
  ): Promise<void> {
    if (selection === undefined) {
      await this.page.goto(path);
    } else {
      const params = new URLSearchParams();
      for (const league of selection.leagues) params.append("league", league);
      params.set("rankBy", selection.rankBy);
      await this.page.goto(`${path}?${params.toString()}`);
    }
    await this.untilInteractive();
  }

  /** Reloads the screen at its current address, as a user's refresh does. */
  async reload(): Promise<void> {
    await this.page.reload();
    await this.untilInteractive();
  }

  /**
   * Waits for the App Router to mount. `next dev`'s React debug channel holds `hydrateRoot` until the dev server sends the
   * page's debug data over its websocket, which a cold or busy server does seconds after `load`: a click, fill or select
   * landing before then is dropped while the native control still shows the change, and a Back press leaves the screen on
   * the old address. `window.nd` is the debugging handle the App Router sets in an effect in development, so it appears
   * once the router has hydrated and listens for history changes; from then on React hydrates on the first input and
   * replays it.
   */
  async untilInteractive(): Promise<void> {
    await this.page.waitForFunction(() => "nd" in window);
  }

  /**
   * Waits until a poll of the sync status has answered and the page has applied that answer: the next poll only starts 10
   * seconds after, so its start proves the earlier answer has rendered. Takes up to two poll periods.
   */
  async waitForSyncPollApplied(): Promise<void> {
    const isPoll = (url: string) =>
      new URL(url).pathname === "/api/sync-status";
    await this.page.waitForResponse((response) => isPoll(response.url()), {
      timeout: 15_000,
    });
    await this.page.waitForRequest((request) => isPoll(request.url()), {
      timeout: 15_000,
    });
  }

  /**
   * Asserts the address is `realm`'s Exchange page, `/{realm}`, and its query carries no realm parameter; `after` names the
   * step that led here, for the failure message. Reads the address once, so it follows a settle point on that step's change.
   */
  expectAddressOnExchangePage(realm: Realm, after: string): void {
    const address = new URL(this.page.url());
    expect(
      address.pathname,
      `the address stays on ${realm}'s Exchange page after ${after}`,
    ).toBe(`/${realm}`);
    expect(
      address.searchParams.has("realm"),
      `the address carries no realm parameter after ${after}`,
    ).toBe(false);
  }

  /** The radio of `option` in the segmented choice named `legend`: the navbar's for Realm, the controls' for any other, such as Base currency. */
  segment(legend: string, option: string): Locator {
    return (legend === "Realm" ? this.navbar : this.controls)
      .getByRole("group", { name: legend, exact: true })
      .getByRole("radio", { name: option, exact: true });
  }

  /** Opens the Leagues picker and returns it; its checkboxes are hidden until it is open. */
  async openLeagues(): Promise<Locator> {
    await this.leaguesButton.click();
    return this.controls.getByRole("group", { name: "Leagues", exact: true });
  }

  /** The block of the open Leagues `picker` under the `heading` "Current" or "Ended"; the heading is plain text, so the block is the picker's child holding it. */
  leaguesGroup(picker: Locator, heading: "Current" | "Ended"): Locator {
    return picker
      .locator(":scope > *")
      .filter({ has: this.page.getByText(heading, { exact: true }) });
  }

  /** Flips "Show low volume" through its label, as a user does: the drawn track covers the switch's own input, so a click on the input never lands. */
  async toggleLowVolume(): Promise<void> {
    await this.lowVolumeSwitch.locator("xpath=ancestor::label[1]").click();
  }

  /**
   * Ranks in Chaos up to League day `day` with low volume shown, from an address at the default of all three. Each change
   * writes the address the next one builds on, so each waits for its own to land first.
   */
  async rankInChaosWithLowVolumeUpTo(day: number): Promise<void> {
    await this.segment("Base currency", "Chaos").click();
    await expect(this.page).toHaveURL(
      (url) => url.searchParams.get("base") === "chaos",
    );
    await this.upToDay.fill(String(day));
    await expect(this.page).toHaveURL(
      (url) => url.searchParams.get("upTo") === String(day),
    );
    await this.toggleLowVolume();
    await expect(this.page).toHaveURL(
      (url) => url.searchParams.get("lowVolume") === "shown",
    );
  }

  /** The tab currently ranking the tables. */
  activeRankByTab(): Locator {
    return this.rankByTabs.getByRole("tab", { selected: true });
  }

  /**
   * The "Rank by" tab of `league`; matched on the name it starts with, since a League ranked short of the Window adds its reach
   * to the tab, and anchored there, so a "Hardcore {league}" twin's tab never matches.
   */
  rankByTab(league: string): Locator {
    return this.rankByTabs.getByRole("tab", {
      name: new RegExp(`^${escapeRegExp(league)}`),
    });
  }

  /**
   * The sync label on the "Rank by" tab of `league`, "{done}/{total} items synced" while it fills or "Updated {n} min ago"
   * once synced; it describes the tab, hidden from its name, so it is reached by its class.
   */
  rankByTabSync(league: string): Locator {
    return this.rankByTab(league).locator(".tab-sync");
  }

  /** The note above the tables saying they rank only what `league` has synced so far. */
  stillSyncingNote(league: string): Locator {
    return this.page
      .getByText(`Ranking incomplete: ${league} is still syncing.`, {
        exact: true,
      })
      .filter({ visible: true });
  }

  /** The note shown in place of the tables when `league` has no item of `type` synced yet; `type` is the label the Type select shows. */
  noItemsSyncedNote(type: string, league: string): Locator {
    return this.page
      .getByText(`No ${type} items synced for ${league} yet.`, { exact: true })
      .filter({ visible: true });
  }

  /** The column holding the Risers and Fallers tables, the tab panel of the active "Rank by" tab. */
  tablesColumn(): Locator {
    return this.page.getByRole("tabpanel");
  }

  /**
   * Asserts the one overview open is on `item`, and `item`'s row in the table titled `title` is the one row selected;
   * `after` names the step that led here, for the failure message.
   */
  async expectOverviewOn(
    title: RankingTableTitle,
    item: string,
    after: string,
  ): Promise<void> {
    await expect(
      this.overviewPanel.overview(item).getByRole("heading", {
        level: 2,
        name: item,
        exact: true,
      }),
      `the overview stays on ${item} after ${after}`,
    ).toBeVisible();
    await expect(
      this.page.getByRole("complementary"),
      `one overview after ${after}`,
    ).toHaveCount(1);
    await expect(
      this.row(title, item),
      `${item} stays selected after ${after}`,
    ).toHaveAttribute("aria-selected", "true");
    await expect(
      this.selectedRows,
      `one row selected after ${after}`,
    ).toHaveCount(1);
  }

  /**
   * Asserts the overview is closed and the tables have their full width back, side by side with their Volume column and the
   * sparkline column headed `window`, no row selected and `item`'s row in the table titled `title` keeping focus; `after`
   * names the step that led here, for the failure message.
   */
  async expectOverviewClosedOn(
    title: RankingTableTitle,
    item: string,
    after: string,
    window: string,
  ): Promise<void> {
    for (const table of ["Risers", "Fallers"] as const) {
      await expect(
        this.columnHeader(table, "Volume"),
        `${table} shows Volume again after ${after}`,
      ).toBeVisible();
      await expect(
        this.columnHeader(table, window),
        `${table} shows the sparkline again after ${after}`,
      ).toBeVisible();
    }
    await expect(
      this.page.getByRole("complementary"),
      `no overview after ${after}`,
    ).toHaveCount(0);
    await expect(
      this.selectedRows,
      `no row selected after ${after}`,
    ).toHaveCount(0);
    await expect(
      this.row(title, item),
      `${item} keeps focus after ${after}`,
    ).toBeFocused();
    await this.layout.expectTablesSideBySide();
  }

  /**
   * Asserts the controls hold `expected`'s Base currency, "Up to day", Show low volume, "Rank by" tab and Leagues, and the
   * tables rank `expected`'s rows with their Changes over the Window it sets. Opens and closes the Leagues picker on the way.
   */
  async expectSelection(expected: ExpectedSelection): Promise<void> {
    await expect(this.lowVolumeSwitch).toBeChecked({
      checked: expected.lowVolumeShown,
    });
    await this.expectSharedSelection(expected);
  }

  /** `expectSelection` without Show low volume, which only the Exchange page has, so it holds on the Stash page too. */
  async expectSharedSelection(
    expected: ExpectedSharedSelection,
  ): Promise<void> {
    await expect(this.segment("Base currency", expected.base)).toBeChecked();
    await expect(this.upToDay).toHaveValue(String(expected.upToDay));
    await expect(this.activeRankByTab()).toHaveAccessibleName(expected.rankBy);
    const leagues = await this.openLeagues();
    for (const league of expected.leagues) {
      await expect(
        leagues.getByRole("checkbox", { name: league, exact: true }),
      ).toBeChecked();
    }
    await expect(leagues.getByRole("checkbox", { checked: true })).toHaveCount(
      expected.leagues.length,
    );
    await this.page.keyboard.press("Escape");
    for (const [title, rows] of [
      ["Risers", expected.risers],
      ["Fallers", expected.fallers],
    ] as const) {
      await expect(
        this.rowHeaders(title).filter({ hasText: expected.itemsMatching }),
      ).toHaveText(rows.map(({ item }) => new RegExp(escapeRegExp(item))));
    }
    await expect(
      this.columnHeader("Risers", `Day 0–${expected.upToDay}`),
    ).toBeVisible();
    for (const [title, rows] of [
      ["Risers", expected.risers],
      ["Fallers", expected.fallers],
    ] as const) {
      for (const { item, change, lowVolume } of rows) {
        await expect(await this.cell(title, item, "Change")).toHaveText(change);
        if (lowVolume === true)
          await expect(
            this.row(title, item).getByText("low volume", { exact: true }),
          ).toBeVisible();
      }
    }
  }

  table(title: RankingTableTitle): Locator {
    return this.page.getByRole("region", { name: title, exact: true });
  }

  /** The column header named `column` in the table titled `title`, such as "Change" or a chip column's League. */
  columnHeader(title: RankingTableTitle, column: string): Locator {
    return this.table(title).getByRole("columnheader", {
      name: column,
      exact: true,
    });
  }

  /** The row headers of the table titled `title`, in rank order. */
  rowHeaders(title: RankingTableTitle): Locator {
    return this.table(title).getByRole("rowheader");
  }

  /** The row header of the item named `item` in the table titled `title`. */
  itemRow(title: RankingTableTitle, item: string): Locator {
    return this.table(title).getByRole("rowheader", { name: item });
  }

  /** The whole row of the item named `item` in the table titled `title`. */
  row(title: RankingTableTitle, item: string): Locator {
    return this.table(title)
      .getByRole("row")
      .filter({ has: this.page.getByRole("rowheader", { name: item }) });
  }

  /**
   * The artwork icon of `item` inside `scope`, such as its row or its overview: an `<img>` named "{item} icon". The monogram
   * tile an item without artwork wears carries the same name as a `role="img"` span, so the tag tells the two apart.
   */
  itemArtwork(scope: Locator, item: string): Locator {
    return scope
      .locator("img")
      .and(this.page.getByRole("img", { name: `${item} icon`, exact: true }));
  }

  /** The sparkline of `item`'s row in the table titled `title`; matched on the name it starts with, since a late item names its first day. */
  sparkline(title: RankingTableTitle, item: string): Locator {
    return this.row(title, item).getByRole("img", {
      name: `${item} rate, day`,
    });
  }

  /**
   * How far down its sparkline `item`'s line ends, as a share of the sparkline's height: near 0 when the last day is its
   * highest rate in the Window, near 1 when it is the lowest. Reads once, so it needs a settle point or `expect.poll`.
   */
  async sparklineEnd(title: RankingTableTitle, item: string): Promise<number> {
    const sparkline = this.sparkline(title, item);
    const box = await sparkline.boundingBox();
    const end = await sparkline.locator(".sparkline-end").boundingBox();
    if (box === null || end === null)
      throw new Error(`The sparkline of ${item} in ${title} has no box`);
    return (end.y + end.height / 2 - box.y) / box.height;
  }

  /**
   * The cell of `item`'s row under the column headed `column`, such as "Change", "Volume" or another selected League's name.
   * Waits for that column header first, so a missing column fails here rather than reading another one.
   */
  async cell(
    title: RankingTableTitle,
    item: string,
    column: string,
  ): Promise<Locator> {
    return this.cellOf(title, this.row(title, item), column);
  }

  /** `cell` for a `row` already told apart from the others of its name, such as one of two variants of an item. */
  async cellOf(
    title: RankingTableTitle,
    row: Locator,
    column: string,
  ): Promise<Locator> {
    const headers = this.table(title).getByRole("columnheader");
    await this.columnHeader(title, column).waitFor();
    const index = (await headers.allInnerTexts()).findIndex(
      (text) => text.trim() === column,
    );
    return row.locator(":scope > th, :scope > td").nth(index);
  }
}
