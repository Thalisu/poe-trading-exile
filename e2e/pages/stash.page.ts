import { expect, type Locator } from "@playwright/test";

import type { ExpectedSharedSelection, RankingPage } from "./ranking.page";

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

  /**
   * Asserts the controls hold `expected`'s Type and Show few listings, then the rest of the selection and the tables as
   * `RankingPage.expectSharedSelection` does.
   */
  async expectSelection(expected: ExpectedStashSelection): Promise<void> {
    await expect(
      this.ranking.typeSelect.getByRole("option", { selected: true }),
    ).toHaveText(expected.type);
    await expect(this.fewListingsSwitch).toBeChecked({
      checked: expected.fewListingsShown,
    });
    await this.ranking.expectSharedSelection(expected);
  }
}
