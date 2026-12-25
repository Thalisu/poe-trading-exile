import { expect, type Locator } from "@playwright/test";

import type { Navbar } from "./navbar.page";
import type { RankingPage } from "./ranking.page";

/** A horizontal stretch of the screen, in pixels. */
export type HorizontalBox = { readonly x: number; readonly width: number };

/** Where the ranking screen lays out its tables, the overview beside them and the notes above them, read from their boxes. */
export class RankingLayout {
  constructor(
    private readonly ranking: Pick<
      RankingPage,
      "controls" | "table" | "tablesColumn"
    >,
    private readonly navbar: Pick<Navbar, "bar">,
  ) {}

  /** Where the column holding the Risers and Fallers tables spans across the screen. Reads the box once, so it needs a settle point first. */
  async tablesColumnBox(): Promise<HorizontalBox> {
    const column = await this.ranking.tablesColumn().boundingBox();
    if (column === null) throw new Error("The tables column has no box");
    return column;
  }

  /**
   * Asserts the Risers and Fallers tables sit side by side, on the same top and equally wide, as they do with no overview open.
   * Reads the boxes once, so it needs a settle point first.
   */
  async expectTablesSideBySide(): Promise<void> {
    const risers = await this.ranking.table("Risers").boundingBox();
    const fallers = await this.ranking.table("Fallers").boundingBox();
    expect(risers, "the Risers table has no box").not.toBeNull();
    expect(fallers, "the Fallers table has no box").not.toBeNull();
    if (risers === null || fallers === null) return;
    expect(
      risers.x + risers.width,
      "Risers ends left of where Fallers starts",
    ).toBeLessThanOrEqual(fallers.x);
    expect(
      fallers.y,
      "Fallers sits beside Risers, on the same top",
    ).toBeCloseTo(risers.y, 0);
    expect(fallers.width, "the two tables are equally wide").toBeCloseTo(
      risers.width,
      0,
    );
  }

  /**
   * Asserts the Risers and Fallers tables are stacked, Fallers below Risers, in a column that keeps the left edge of the
   * `fullWidth` the tables spanned before and gives the larger share of that width to `beside`, which fills the rest of it
   * to the column's right. Reads the boxes once, so it needs a settle point first.
   */
  async expectTablesStacked(
    beside: Locator,
    fullWidth: HorizontalBox,
  ): Promise<void> {
    const [column, risers, fallers, side] = await Promise.all([
      this.ranking.tablesColumn().boundingBox(),
      this.ranking.table("Risers").boundingBox(),
      this.ranking.table("Fallers").boundingBox(),
      beside.boundingBox(),
    ]);
    expect(column, "the tables column has no box").not.toBeNull();
    expect(risers, "the Risers table has no box").not.toBeNull();
    expect(fallers, "the Fallers table has no box").not.toBeNull();
    expect(side, "the element beside the tables has no box").not.toBeNull();
    if (column === null || risers === null || fallers === null || side === null)
      return;
    expect(fallers.y, "Fallers sits below Risers").toBeGreaterThanOrEqual(
      risers.y + risers.height,
    );
    expect(fallers.x, "Fallers starts where Risers starts").toBeCloseTo(
      risers.x,
      0,
    );
    expect(
      column.x,
      "the tables column starts where the full-width tables started",
    ).toBeCloseTo(fullWidth.x, 0);
    expect(
      side.x,
      "the element beside the tables sits right of the tables column",
    ).toBeGreaterThanOrEqual(column.x + column.width);
    expect(
      side.x + side.width,
      "the element beside the tables ends where the full-width tables ended",
    ).toBeCloseTo(fullWidth.x + fullWidth.width, 0);
    expect(
      column.width,
      "the tables column is narrower than the element beside it",
    ).toBeLessThan(side.width);
  }

  /** Asserts `element` ends above where the Risers and Fallers tables start. Reads the boxes once, so it needs a settle point first. */
  async expectAboveTables(element: Locator): Promise<void> {
    const [above, risers, fallers] = await Promise.all([
      element.boundingBox(),
      this.ranking.table("Risers").boundingBox(),
      this.ranking.table("Fallers").boundingBox(),
    ]);
    expect(above, "the element above the tables has no box").not.toBeNull();
    expect(risers, "the Risers table has no box").not.toBeNull();
    expect(fallers, "the Fallers table has no box").not.toBeNull();
    if (above === null || risers === null || fallers === null) return;
    expect(
      above.y + above.height,
      "the element ends above the Risers table",
    ).toBeLessThanOrEqual(risers.y);
    expect(
      above.y + above.height,
      "the element ends above the Fallers table",
    ).toBeLessThanOrEqual(fallers.y);
  }

  /**
   * Asserts `elements` follow one another on screen as a page is read: each one sits right of the one before it on the same
   * row, or below it. Reads the boxes once, so it needs a settle point first.
   */
  async expectInReadingOrder(
    elements: readonly { readonly name: string; readonly element: Locator }[],
  ): Promise<void> {
    const placed = await Promise.all(
      elements.map(async ({ name, element }) => {
        const box = await element.boundingBox();
        if (box === null) throw new Error(`${name} has no box`);
        return { name, box };
      }),
    );
    for (const [index, { name, box }] of placed.slice(1).entries()) {
      const before = placed[index];
      const below = box.y >= before.box.y + before.box.height;
      const rightOnTheRow =
        box.x >= before.box.x + before.box.width &&
        box.y + box.height > before.box.y;
      expect(
        below || rightOnTheRow,
        `${name} comes right after ${before.name} on screen`,
      ).toBe(true);
    }
  }

  /**
   * Asserts `right` starts where `left` has ended, on the same line of text: its middle falls within `left`'s height. Reads
   * the boxes once, so it needs a settle point first.
   */
  async expectRightOnTheSameLine(left: Locator, right: Locator): Promise<void> {
    const [before, after] = await Promise.all([
      left.boundingBox(),
      right.boundingBox(),
    ]);
    if (before === null || after === null)
      throw new Error("One of the two elements on the line has no box");
    expect(
      after.x,
      "the second element starts right of the first",
    ).toBeGreaterThanOrEqual(before.x + before.width);
    const middle = after.y + after.height / 2;
    expect(
      middle,
      "the second element is not on a line above the first",
    ).toBeGreaterThan(before.y);
    expect(
      middle,
      "the second element is not on a line below the first",
    ).toBeLessThan(before.y + before.height);
  }

  /**
   * Asserts the navbar ends above where `element` starts; `name` names the element in the failure message. Reads the boxes
   * once, so it needs a settle point first.
   */
  async expectUnderNavbar(element: Locator, name: string): Promise<void> {
    const [navbar, under] = await Promise.all([
      this.navbar.bar.boundingBox(),
      element.boundingBox(),
    ]);
    if (navbar === null || under === null)
      throw new Error(`The navbar or ${name} has no box`);
    expect(
      navbar.y + navbar.height,
      `the navbar ends above ${name}`,
    ).toBeLessThanOrEqual(under.y);
  }

  /**
   * Asserts the ranking stands clear of the navbar: the navbar ends above the ranking controls, and the controls end above
   * the Risers and Fallers tables. Reads the boxes once, so it needs a settle point first.
   */
  async expectBelowNavbar(): Promise<void> {
    await this.expectUnderNavbar(this.ranking.controls, "the ranking controls");
    await this.expectAboveTables(this.ranking.controls);
  }
}
