import type { Locator, Page } from "@playwright/test";

/** What the site shows at an address that opens no page, reached by role only, so the pages `cacheComponents` keeps hidden stay out of reach. */
export class NotFoundPage {
  /** The sentence that says why the address opens no page, the level-1 heading in the `main` landmark. Any page's own title sits there too, so assert its text. */
  readonly reason: Locator;

  constructor(private readonly page: Page) {
    this.reason = page.getByRole("main").getByRole("heading", { level: 1 });
  }

  /** The way out of the missing page, the link to the Exchange page of `realm`. */
  exchangeLink(realm: "PoE 1" | "PoE 2"): Locator {
    return this.page.getByRole("main").getByRole("link", {
      name: `Go to ${realm}'s Exchange page`,
      exact: true,
    });
  }
}
