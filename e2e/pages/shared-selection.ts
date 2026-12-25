import { expect } from "@playwright/test";

import type { ExpectedRow, RankingPage } from "./ranking.page";
import { escapeRegExp } from "./text";

/** The choices the Exchange and the Stash controls share and the ranking they draw, as `expectSharedSelection` reads them back. */
export type ExpectedSharedSelection = {
  readonly base: string;
  readonly upToDay: number;
  readonly rankBy: string;
  /** Every League checked in the Leagues picker, and no other. */
  readonly leagues: readonly string[];
  /** Only the rows whose name holds this text are read, so items the seed does not own stay out of the lists. */
  readonly itemsMatching: string;
  /** The full lists of rows matching `itemsMatching`, in rank order. */
  readonly risers: readonly ExpectedRow[];
  readonly fallers: readonly ExpectedRow[];
};

/** Asserts the controls and the tables of the Exchange or the Stash page hold `expected`; Show low volume, which only the Exchange page has, is left out. */
export async function expectSharedSelection(
  ranking: RankingPage,
  expected: ExpectedSharedSelection,
): Promise<void> {
  await expect(ranking.segment("Base currency", expected.base)).toBeChecked();
  await expect(ranking.upToDay).toHaveValue(String(expected.upToDay));
  await expect(ranking.activeRankByTab()).toHaveAccessibleName(expected.rankBy);
  const leagues = await ranking.openLeagues();
  for (const league of expected.leagues) {
    await expect(
      leagues.getByRole("checkbox", { name: league, exact: true }),
    ).toBeChecked();
  }
  await expect(leagues.getByRole("checkbox", { checked: true })).toHaveCount(
    expected.leagues.length,
  );
  await ranking.controls.page().keyboard.press("Escape");
  for (const [title, rows] of [
    ["Risers", expected.risers],
    ["Fallers", expected.fallers],
  ] as const) {
    await expect(
      ranking.rowHeaders(title).filter({ hasText: expected.itemsMatching }),
    ).toHaveText(rows.map(({ item }) => new RegExp(escapeRegExp(item))));
  }
  await expect(
    ranking.columnHeader("Risers", `Day 0–${expected.upToDay}`),
  ).toBeVisible();
  for (const [title, rows] of [
    ["Risers", expected.risers],
    ["Fallers", expected.fallers],
  ] as const) {
    for (const { item, change, lowVolume } of rows) {
      await expect(await ranking.cell(title, item, "Change")).toHaveText(
        change,
      );
      if (lowVolume === true)
        await expect(
          ranking.row(title, item).getByText("low volume", { exact: true }),
        ).toBeVisible();
    }
  }
}
