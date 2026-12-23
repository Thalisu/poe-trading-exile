import type { Locator, Page } from "@playwright/test";

/** A Realm's Cards page, at `/{realm}/cards`, reached by role only, so the pages `cacheComponents` keeps hidden stay out of reach. */
export class CardsPage {
  /** The Cards page's own title, the level-1 heading "Cards" in the `main` landmark, which tells it apart from the not-found page. */
  readonly heading: Locator;
  /** The line telling the trader the Cards page is still to come, in the `main` landmark. */
  readonly workInProgress: Locator;

  constructor(page: Page) {
    const main = page.getByRole("main");
    this.heading = main.getByRole("heading", {
      level: 1,
      name: "Cards",
      exact: true,
    });
    this.workInProgress = main.getByText("This page is a work in progress.", {
      exact: true,
    });
  }
}
