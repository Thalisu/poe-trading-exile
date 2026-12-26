import { dayZeros } from "./data/day-zero";
import { daily, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { rankInChaosWithLowVolumeUpTo } from "./pages/ranking.flows";
import { type ExpectedSelection, RankingPage } from "./pages/ranking.page";

test('reloading, going back once or opening the saved address in a new browser shows the same Base currency, "Up to day", Show low volume, "Rank by" tab, Leagues and ranking', async ({
  browser,
  page,
  seedLeague,
}) => {
  const [leagueADay, leagueBDay] = dayZeros(2);
  // Eight League days, so "Up to day" reaches 7. Divine doubles against chaos on day 7 only, so every Change up to day 7
  // reads doubled in chaos. A ranks item-0 over item-1, B the other way round; item-3 trades under the volume floor in both.
  const divineDoublesOnDay7 = daily(
    [100, 100, 100, 100, 100, 100, 100, 200].map(
      (divineInChaos) => 1 / divineInChaos,
    ),
  );
  const flatTo = (last: number, volume?: number) =>
    daily([1, 1, 1, 1, 1, 1, 1, last], volume);
  const leagueA = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(leagueADay),
      histories: [flatTo(1.5), flatTo(1.25), flatTo(0.25), flatTo(1.1, 5)],
      secondaryHistory: divineDoublesOnDay7,
    }),
  );
  const leagueB = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(leagueBDay),
      histories: [flatTo(1.25), flatTo(1.5), flatTo(0.25), flatTo(1.1, 5)],
      secondaryHistory: divineDoublesOnDay7,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [leagueA.name, leagueB.name],
    rankBy: leagueA.name,
  });

  await rankInChaosWithLowVolumeUpTo(page, ranking, 7);
  await ranking.rankByTab(leagueB.name).click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("rankBy") === leagueB.name,
  );
  const savedAddress = page.url();

  // Every selection made above, with the tables ranked by `rankBy` in chaos from Day 0 to League day 7, low volume shown.
  // The seeded items only: the chaos item itself ranks among them too. Full lists of rows, so the low-volume item is in.
  const selectionRankedBy = (rankBy: "A" | "B"): ExpectedSelection => {
    const [first, second] =
      rankBy === "A" ? ["item-0", "item-1"] : ["item-1", "item-0"];
    return {
      base: "Chaos",
      upToDay: 7,
      lowVolumeShown: true,
      rankBy: rankBy === "A" ? leagueA.name : leagueB.name,
      leagues: [leagueA.name, leagueB.name],
      itemsMatching: "item-",
      risers: [
        { item: first, change: "+200%" },
        { item: second, change: "+150%" },
        { item: "item-3", change: "+120%", lowVolume: true },
      ],
      fallers: [{ item: "item-2", change: "-50%" }],
    };
  };

  await ranking.reload();
  await ranking.expectSelection(selectionRankedBy("B"));

  await page.goBack();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("rankBy") === leagueA.name,
  );
  await ranking.expectSelection(selectionRankedBy("A"));

  const bookmark = await browser.newContext();
  try {
    const bookmarkPage = await bookmark.newPage();
    await bookmarkPage.goto(savedAddress);
    await new RankingPage(bookmarkPage).expectSelection(selectionRankedBy("B"));
  } finally {
    await bookmark.close();
  }
});
