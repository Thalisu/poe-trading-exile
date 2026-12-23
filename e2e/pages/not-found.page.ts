import type { Locator, Page } from "@playwright/test";

/** What the site shows at an address that opens no page, reached by role only, so the pages `cacheComponents` keeps hidden stay out of reach. */
export class NotFoundPage {
  /** The sentence that says why the address opens no page, the level-1 heading in the `main` landmark. Any page's own title sits there too, so assert its text. */
  readonly reason: Locator;

  constructor(page: Page) {
    this.reason = page.getByRole("main").getByRole("heading", { level: 1 });
  }
}
