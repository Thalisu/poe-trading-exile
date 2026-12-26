import { expect, type Locator } from "@playwright/test";

import type { PinnedLeagues, RankingPage } from "./ranking.page";
import {
  type ExpectedSharedSelection,
  expectSharedSelection,
} from "./shared-selection";

/** Every choice of the Stash page's controls and the ranking they draw, as `StashPage.expectSelection` reads them back. */
export type ExpectedStashSelection = ExpectedSharedSelection & {
  /** The stash type by the label the Type select shows, such as "Unique Weapon". */
  readonly type: string;
  readonly fewListingsShown: boolean;
};

/**
 * What a Realm's Stash page, at `/{realm}/stash`, has of its own; its other controls, "Rank by" tabs, tables and overview
 * are the Exchange page's, so they are reached through `ranking`.
 */
export class StashPage {
  readonly fewListingsSwitch: Locator;

  constructor(private readonly ranking: RankingPage) {
    this.fewListingsSwitch = ranking.controls.getByRole("switch", {
      name: "Show few listings",
    });
  }

  /** Opens PoE 1's Stash page pinned to `selection`'s Leagues, everything else at its defaults. */
  async goto(selection: PinnedLeagues): Promise<void> {
    await this.ranking.goto(selection, "/poe1/stash");
  }

  /**
   * Asserts the screen reads Base currency, Type, Leagues, Window, Show few listings, then the "Rank by" tabs, then Risers and
   * Fallers. Reads the boxes once, so it needs a settle point first.
   */
  async expectControlsThenTabsThenTables(): Promise<void> {
    const { controls } = this.ranking;
    await this.ranking.layout.expectInReadingOrder([
      {
        name: "Base currency",
        element: controls.getByRole("group", {
          name: "Base currency",
          exact: true,
        }),
      },
      { name: "Type", element: this.ranking.typeSelect },
      { name: "Leagues", element: this.ranking.leaguesButton },
      {
        name: "Window",
        element: controls.getByRole("spinbutton", { name: "Window" }),
      },
      { name: "Show few listings", element: this.fewListingsSwitch },
      { name: 'the "Rank by" tabs', element: this.ranking.rankByTabs },
      { name: "Risers", element: this.ranking.table("Risers") },
      { name: "Fallers", element: this.ranking.table("Fallers") },
    ]);
  }

  /** Flips "Show few listings" through its text, as a user does: the drawn track covers the switch's own input, so a click on the input never lands. */
  async toggleFewListings(): Promise<void> {
    await this.ranking.controls
      .getByText("Show few listings", { exact: true })
      .click();
  }

  /** Every tag beside the item's name in `row`, such as its variant or "few listings"; a tag has no role, so it is reached by its class. */
  tags(row: Locator): Locator {
    return row.getByRole("rowheader").locator(".tag");
  }

  /**
   * Asserts the controls hold `expected`'s Type and Show few listings, then the rest of the selection and the tables as
   * `expectSharedSelection` does, and that the rows expected with `fewListings` are tagged "few listings" and no
   * other expected row is.
   */
  async expectSelection(expected: ExpectedStashSelection): Promise<void> {
    await expect(
      this.ranking.typeSelect.getByRole("option", { selected: true }),
    ).toHaveText(expected.type);
    await expect(this.fewListingsSwitch).toBeChecked({
      checked: expected.fewListingsShown,
    });
    await expectSharedSelection(this.ranking, expected);
    for (const [title, rows] of [
      ["Risers", expected.risers],
      ["Fallers", expected.fallers],
    ] as const) {
      for (const { item, fewListings = false } of rows) {
        await expect(
          this.ranking
            .row(title, item)
            .getByText("few listings", { exact: true })
            .filter({ visible: true }),
          `${item} in ${title} is ${fewListings ? "" : "not "}tagged "few listings"`,
        ).toHaveCount(fewListings ? 1 : 0);
      }
    }
  }
}
