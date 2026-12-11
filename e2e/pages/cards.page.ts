import type { Locator, Page } from "@playwright/test";

/** A Realm's Cards page, at `/{realm}/cards`, reached by role only, so the pages `cacheComponents` keeps hidden stay out of reach. */
export class CardsPage {
  /** The Cards page's own title, the level-1 heading "Cards" in the `main` landmark, which tells it apart from the not-found page. */
  readonly heading: Locator;

  constructor(page: Page) {
    this.heading = page
      .getByRole("main")
      .getByRole("heading", { level: 1, name: "Cards", exact: true });
  }
}
