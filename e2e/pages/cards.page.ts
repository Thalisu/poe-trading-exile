import type { Locator, Page } from "@playwright/test";

const tableRoles = ["table", "grid", "treegrid"] as const;

const controlRoles = [
  "button",
  "checkbox",
  "combobox",
  "link",
  "listbox",
  "menuitem",
  "radio",
  "searchbox",
  "slider",
  "spinbutton",
  "switch",
  "tab",
  "textbox",
] as const;

function anyOfRoles(
  scope: Locator,
  [first, ...others]: typeof tableRoles | typeof controlRoles,
): Locator {
  return others.reduce<Locator>(
    (found, role) => found.or(scope.getByRole(role)),
    scope.getByRole(first),
  );
}

/** A Realm's Cards page, at `/{realm}/cards`, reached by role only, so the pages `cacheComponents` keeps hidden stay out of reach. */
export class CardsPage {
  /** The page's own body, the `main` landmark; the navbar's links and Realm switch sit outside it. */
  readonly body: Locator;
  /** The Cards page's own title, the level-1 heading "Cards" in the `main` landmark, which tells it apart from the not-found page. */
  readonly heading: Locator;
  /** The line telling the trader the Cards page is still to come, in the `main` landmark. */
  readonly workInProgress: Locator;
  /** Every table in the page's body, whatever its name. */
  readonly tables: Locator;
  /** Everything in the page's body a trader could press, type in or choose from, whatever its name. */
  readonly controls: Locator;

  constructor(page: Page) {
    this.body = page.getByRole("main");
    this.heading = this.body.getByRole("heading", {
      level: 1,
      name: "Cards",
      exact: true,
    });
    this.workInProgress = this.body.getByText(
      "This page is a work in progress.",
      {
        exact: true,
      },
    );
    this.tables = anyOfRoles(this.body, tableRoles);
    this.controls = anyOfRoles(this.body, controlRoles);
  }
}
