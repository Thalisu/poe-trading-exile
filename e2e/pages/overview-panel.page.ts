import type { Locator, Page } from "@playwright/test";

import { type AxisSpan, spanWithin } from "./geometry";
import { escapeRegExp } from "./text";

/** The overview panel of the ranking screen, the complementary region comparing one item across the selected Leagues. */
export class OverviewPanel {
  constructor(private readonly page: Page) {}

  /** The overview panel comparing the item named `item`, once its comparison has loaded; it is labelled by the item's name. */
  overview(item: string): Locator {
    return this.page.getByRole("complementary", { name: item, exact: true });
  }

  /** The radio of `option`, "Index" or "Rate", in the "Chart scale" choice of `item`'s overview. */
  chartScale(item: string, option: "Index" | "Rate"): Locator {
    return this.overview(item)
      .getByRole("group", { name: "Chart scale", exact: true })
      .getByRole("radio", { name: option, exact: true });
  }

  /** The button closing `item`'s overview; it draws a × with no text, so it is reached by its accessible name. */
  overviewCloseButton(item: string): Locator {
    return this.overview(item).getByRole("button", {
      name: "Close the overview",
      exact: true,
    });
  }

  /** The overlay chart of `item`'s overview. */
  overviewChart(item: string): Locator {
    return this.overview(item).getByRole("figure");
  }

  /** The lines of `item`'s overlay chart, one per League where it is traded; the chart's SVG is hidden from assistive technology, so they are reached by class. */
  chartLines(item: string): Locator {
    return this.overviewChart(item).locator("svg path.chart-line");
  }

  /** The coverage lanes under `item`'s overlay chart, one per selected League. */
  coverageLanes(item: string): Locator {
    return this.overview(item)
      .getByRole("list", { name: "Coverage by League", exact: true })
      .getByRole("listitem");
  }

  /** The coverage lane of `league` in `item`'s overview; each lane starts with its League's name. */
  coverageLane(item: string, league: string): Locator {
    return this.coverageLanes(item).filter({
      hasText: new RegExp(`^${escapeRegExp(league)}`),
    });
  }

  /**
   * The value closing the coverage lane of `league` in `item`'s overview: where that League's line ends, in the chart's scale.
   * It has no role, so it is reached by its title, "Index {n} on day {d}" or "{rate} {Base currency} on day {d}".
   */
  coverageLaneValue(item: string, league: string): Locator {
    return this.coverageLane(item, league).getByTitle(/ on day \d+$/);
  }

  /**
   * The line of `league` in `item`'s overlay chart, the one drawn in the colour of that League's lane swatch. Both are hidden
   * from assistive technology, so the colour is matched through the `series-{n}` class they share.
   */
  async chartLine(item: string, league: string): Promise<Locator> {
    const swatch = await this.coverageLane(item, league)
      .locator(".lane-swatch")
      .getAttribute("class");
    const series = swatch?.match(/\bseries-\d+\b/)?.[0];
    if (series === undefined)
      throw new Error(
        `The coverage lane of ${league} in the overview of ${item} has no colour`,
      );
    return this.overviewChart(item).locator(`svg path.chart-line.${series}`);
  }

  /**
   * Where the line of `league` starts and ends along `item`'s chart, as shares of the plot's width: 0 at Day 0, 1 at day N.
   * Reads once, so it needs a settle point.
   */
  async chartLineSpan(item: string, league: string): Promise<AxisSpan> {
    const line = await this.chartLine(item, league);
    return spanWithin(
      line,
      line,
      this.overviewChart(item).locator("svg.chart-svg"),
    );
  }

  /**
   * Where the coverage lane of `league` in `item`'s overview is drawn, from its first run's start to its last run's end, as
   * shares of the lane's track: 0 at Day 0, 1 at day N. Reads once, so it needs a settle point.
   */
  async coverageLaneSpan(item: string, league: string): Promise<AxisSpan> {
    const lane = this.coverageLane(item, league);
    const runs = lane.locator(".lane-run");
    return spanWithin(runs.first(), runs.last(), lane.locator(".lane-track"));
  }

  /**
   * The "no data" stretch in the coverage lane of `league` in `item`'s overview, over the days before a late item's first
   * point. It has no role, so it is reached by the hint it carries, "No data on day 0" or "No data from day 0 to day {n}".
   */
  coverageLaneNoData(item: string, league: string): Locator {
    return this.coverageLane(item, league).getByTitle(/^No data /);
  }

  /**
   * The days `coverageLaneNoData` covers, as shares of the lane's track: 0 at Day 0, 1 at day N. Reads once, so it needs a
   * settle point.
   */
  async coverageLaneNoDataSpan(
    item: string,
    league: string,
  ): Promise<AxisSpan> {
    const noData = this.coverageLaneNoData(item, league);
    return spanWithin(
      noData,
      noData,
      this.coverageLane(item, league).locator(".lane-track"),
    );
  }

  /** The facts table of `item`'s overview, one row per selected League. */
  factsTable(item: string): Locator {
    return this.overview(item).getByRole("table", {
      name: "Facts by League",
      exact: true,
    });
  }

  /** The League row headers of `item`'s facts table, one per selected League. */
  factsLeagues(item: string): Locator {
    return this.factsTable(item).getByRole("rowheader");
  }

  /** The column headers of `item`'s facts table, in order. */
  factsColumns(item: string): Locator {
    return this.factsTable(item).getByRole("columnheader");
  }

  /** The row of `league` in `item`'s facts table; its League name is the row header, its values are the cells after it. */
  factsRow(item: string, league: string): Locator {
    return this.factsTable(item)
      .getByRole("row")
      .filter({
        has: this.page.getByRole("rowheader", { name: league, exact: true }),
      });
  }
}
