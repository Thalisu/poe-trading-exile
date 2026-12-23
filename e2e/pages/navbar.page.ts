import { expect, type Locator } from "@playwright/test";

import type { RankingPage } from "./ranking.page";

/** The navbar across the top of every page: the wordmark, the Realm's pages and the Realm switch, reached by role only. */
export class Navbar {
  /** The "Trading Exile" link to the Realm's Exchange page. */
  readonly wordmark: Locator;
  /** The navigation landmark holding one link per page of the Realm. */
  readonly pages: Locator;
  /** The links of `pages`, in the order they are shown. */
  readonly pageLinks: Locator;
  /** The "PoE 1" / "PoE 2" segmented choice. */
  readonly realmSwitch: Locator;

  constructor(
    private readonly ranking: Pick<RankingPage, "navbar" | "segment">,
  ) {
    this.wordmark = ranking.navbar.getByRole("link", {
      name: "Trading Exile",
      exact: true,
    });
    this.pages = ranking.navbar.getByRole("navigation", {
      name: "Pages",
      exact: true,
    });
    this.pageLinks = this.pages.getByRole("link");
    this.realmSwitch = ranking.navbar.getByRole("group", {
      name: "Realm",
      exact: true,
    });
  }

  /** Asserts the Realm switch offers both Realms, with `selected` the one checked. */
  async expectRealmSelected(selected: "PoE 1" | "PoE 2"): Promise<void> {
    for (const realm of ["PoE 1", "PoE 2"] as const) {
      await expect(
        this.ranking.segment("Realm", realm),
        `the Realm switch shows ${realm} ${realm === selected ? "selected" : "not selected"}`,
      ).toBeChecked({ checked: realm === selected });
    }
  }

  /**
   * Asserts the wordmark, the pages and the Realm switch stand left to right, none overlapping the next. Reads the boxes
   * once, so it needs a settle point first.
   */
  async expectLeftToRight(): Promise<void> {
    const [wordmark, pages, realmSwitch] = await Promise.all([
      this.wordmark.boundingBox(),
      this.pages.boundingBox(),
      this.realmSwitch.boundingBox(),
    ]);
    if (wordmark === null || pages === null || realmSwitch === null)
      throw new Error("A part of the navbar has no box");
    expect(
      wordmark.x + wordmark.width,
      "the wordmark ends left of where the pages start",
    ).toBeLessThanOrEqual(pages.x);
    expect(
      pages.x + pages.width,
      "the pages end left of where the Realm switch starts",
    ).toBeLessThanOrEqual(realmSwitch.x);
  }
}
