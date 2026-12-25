import { expect, type Locator, type Page } from "@playwright/test";

/** A page of the site by the label its navbar link shows. */
export type PageLabel = "Exchange" | "Stash" | "Cards";

/** Where the navbar and its parts stand on screen, as `Navbar.placement` reads them. */
export type NavbarPlacement = Readonly<
  Record<
    "bar" | "wordmark" | "pages" | "realmSwitch",
    { x: number; y: number; width: number; height: number }
  >
>;

/** The navbar across the top of every page: the wordmark, the Realm's pages and the Realm switch, reached by role only. */
export class Navbar {
  /** The banner landmark holding the pages and the Realm switch. */
  readonly bar: Locator;
  /** Everything under the navbar, the element around the `main` landmark that carries the busy state of a Realm switch; it has no role, so it is reached by that state. */
  private readonly underNavbar: Locator;
  /** The "Trading Exile" link to the Realm's Exchange page. */
  readonly wordmark: Locator;
  /** The navigation landmark holding one link per page of the Realm. */
  readonly pages: Locator;
  /** The links of `pages`, in the order they are shown. */
  readonly pageLinks: Locator;
  /** The "PoE 1" / "PoE 2" segmented choice. */
  readonly realmSwitch: Locator;

  constructor(page: Page) {
    this.bar = page.getByRole("banner");
    this.underNavbar = page
      .locator("[aria-busy]")
      .filter({ has: page.getByRole("main") });
    this.wordmark = this.bar.getByRole("link", {
      name: "Trading Exile",
      exact: true,
    });
    this.pages = this.bar.getByRole("navigation", {
      name: "Pages",
      exact: true,
    });
    this.pageLinks = this.pages.getByRole("link");
    this.realmSwitch = this.bar.getByRole("group", {
      name: "Realm",
      exact: true,
    });
  }

  /** The radio of `realm` in the Realm switch. */
  realm(realm: "PoE 1" | "PoE 2"): Locator {
    return this.realmSwitch.getByRole("radio", { name: realm, exact: true });
  }

  /** The link to `page` among the Realm's pages. */
  pageLink(page: PageLabel): Locator {
    return this.pages.getByRole("link", { name: page, exact: true });
  }

  /** Asserts the Realm switch offers both Realms, with `selected` the one checked. */
  async expectRealmSelected(selected: "PoE 1" | "PoE 2"): Promise<void> {
    for (const realm of ["PoE 1", "PoE 2"] as const) {
      await expect(
        this.realm(realm),
        `the Realm switch shows ${realm} ${realm === selected ? "selected" : "not selected"}`,
      ).toBeChecked({ checked: realm === selected });
    }
  }

  /** Asserts everything under the navbar is announced as busy and dimmed, or, with `busy` false, neither; `message` says when. */
  async expectBusyUnderNavbar(busy: boolean, message: string): Promise<void> {
    await expect(this.underNavbar, message).toHaveAttribute(
      "aria-busy",
      String(busy),
    );
    const dimmed = expect(this.underNavbar, message);
    await (busy ? dimmed.not : dimmed).toHaveCSS("opacity", "1");
  }

  /** Asserts `current` is the one link announced as the current page and the one page link underlined; retries until both hold. */
  async expectCurrentPage(current: PageLabel): Promise<void> {
    await expect(
      this.bar.locator('[aria-current="page"]'),
      `${current} is the one link announced as the current page`,
    ).toHaveText([current]);
    await expect
      .poll(() => this.underlinedPages(), {
        message: `${current} is the one page link underlined`,
      })
      .toEqual([current]);
  }

  /** Asserts no link is announced as the current page and no page link is underlined. Holds on a navbar not yet drawn, so it needs a settle point first. */
  async expectNoCurrentPage(): Promise<void> {
    await expect(
      this.bar.locator('[aria-current="page"]'),
      "no link is announced as the current page",
    ).toHaveCount(0);
    await expect
      .poll(() => this.underlinedPages(), {
        message: "no page link is underlined",
      })
      .toEqual([]);
  }

  /** The labels of the page links with an underline showing. The line is each link's `::after`, which no locator reaches. */
  private underlinedPages(): Promise<string[]> {
    return this.pageLinks.evaluateAll((links) =>
      links
        .filter((link) => {
          const line = getComputedStyle(link, "::after");
          // Without `content` nothing is drawn, yet the other properties still compute as if it were.
          return (
            line.content !== "none" &&
            parseFloat(line.height) > 0 &&
            line.backgroundColor !== "rgba(0, 0, 0, 0)"
          );
        })
        .map((link) => link.textContent ?? ""),
    );
  }

  /**
   * The boxes of the navbar and its parts, to compare across a step that must not move them. Reads them once, so it needs a
   * settle point first; a part that is not on screen throws.
   */
  async placement(): Promise<NavbarPlacement> {
    const [bar, wordmark, pages, realmSwitch] = await Promise.all([
      this.bar.boundingBox(),
      this.wordmark.boundingBox(),
      this.pages.boundingBox(),
      this.realmSwitch.boundingBox(),
    ]);
    if (
      bar === null ||
      wordmark === null ||
      pages === null ||
      realmSwitch === null
    )
      throw new Error("The navbar or a part of it has no box");
    return { bar, wordmark, pages, realmSwitch };
  }

  /**
   * Asserts the wordmark, the pages and the Realm switch stand left to right, none overlapping the next. Reads the boxes
   * once, so it needs a settle point first.
   */
  async expectLeftToRight(): Promise<void> {
    const { wordmark, pages, realmSwitch } = await this.placement();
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
