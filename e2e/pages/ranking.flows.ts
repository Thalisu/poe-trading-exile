import { expect } from "@playwright/test";
import { type Page } from "@playwright/test";
import { type RankingPage } from "./ranking.page";

/**
 * Ranks in Chaos up to League day `day` with low volume shown, from an address at the default of all three. Each change
 * writes the address the next one builds on, so each waits for its own to land first.
 */
export async function rankInChaosWithLowVolumeUpTo(
  page: Page,
  ranking: RankingPage,
  day: number,
): Promise<void> {
  await ranking.segment("Base currency", "Chaos").click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("base") === "chaos",
  );
  await ranking.upToDay.fill(String(day));
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("upTo") === String(day),
  );
  await ranking.toggleLowVolume();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("lowVolume") === "shown",
  );
}
