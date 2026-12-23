import { settleStashItems, startStashPass } from "./backend/leagues";
import { dayZeros } from "./data/day-zero";
import { daily, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { Navbar } from "./pages/navbar.page";
import { RankingPage } from "./pages/ranking.page";
import { StashPage } from "./pages/stash.page";

test('pressing Stash on PoE 1\'s Exchange page left in Chaos at another "Up to day", another "Rank by", low volume shown and an overview open opens the Stash page, marked and still in Chaos, with everything else at its defaults', async ({
  page,
  withSoleLeagues,
}) => {
  const [currentDay, endedDay] = dayZeros(2);
  // Chaos doubles against the Divine on day 3, so every Change in Chaos differs from the same Change in Divine.
  const chaosDoublingOnDayThree = daily([
    0.01, 0.01, 0.01, 0.02, 0.02, 0.02, 0.02, 0.02,
  ]);
  const exchange = {
    realm: "poe1",
    listed: 2,
    synced: 2,
    histories: [
      daily([1, 1, 1, 2, 2, 2, 2, 6]),
      daily([1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.25]),
    ],
    secondaryHistory: chaosDoublingOnDayThree,
  } as const;
  // Every selection left behind would rank these otherwise: up to day 7 the two risers swap places, the ended League holds
  // them the other way round, and stash-3, under the listing floor, would rank first.
  const riser = daily([1, 1, 1, 4, 4, 4, 4, 3]);
  const smallerRiser = daily([1, 1, 1, 3, 3, 3, 3, 8]);
  const faller = daily([1, 1, 1, 1, 1, 1, 1, 0.5]);
  const fewListings = daily([1, 1, 1, 8, 8, 8, 8, 8], 5);
  const ranking = new RankingPage(page);
  const navbar = new Navbar(ranking);
  const stash = new StashPage(ranking);

  await withSoleLeagues(
    [
      leagueWithItems({
        ...exchange,
        standing: "current",
        start: known(currentDay),
      }),
      leagueWithItems({
        ...exchange,
        standing: "ended",
        start: known(endedDay),
      }),
    ],
    "rank-stash-items",
    async ([current, ended]) => {
      for (const [seed, first, second] of [
        [current, riser, smallerRiser],
        [ended, smallerRiser, riser],
      ] as const) {
        const histories = {
          "stash-0": first,
          "stash-1": second,
          "stash-2": faller,
          "stash-3": fewListings,
        };
        await startStashPass({ seed, itemIds: Object.keys(histories) });
        await settleStashItems({ seed, histories });
      }

      await ranking.goto();

      // Each change writes the address the next one builds on, so each waits for its own to land first.
      await ranking.segment("Base currency", "Chaos").click();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("base") === "chaos",
      );
      await ranking.upToDay.fill("7");
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("upTo") === "7",
      );
      await ranking.toggleLowVolume();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("lowVolume") === "shown",
      );
      await ranking.rankByTab(ended.name).click();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("rankBy") === ended.name,
      );
      await ranking.itemRow("Risers", "item-0").click();
      await ranking.expectOverviewOn("Risers", "item-0", "the click");

      await navbar.pageLink("Stash").click();
      await page.waitForURL((url) => url.pathname === "/poe1/stash");

      await navbar.expectCurrentPage("Stash");
      await stash.expectSelection({
        base: "Chaos",
        type: "Unique Weapon",
        upToDay: 3,
        fewListingsShown: false,
        rankBy: current.name,
        leagues: [current.name, ended.name],
        itemsMatching: "stash-",
        risers: [
          { item: "stash-0", change: "+100%" },
          { item: "stash-1", change: "+50%" },
        ],
        fallers: [{ item: "stash-2", change: "-50%" }],
      });
      await expect(
        page.getByRole("complementary"),
        "no overview open on the Stash page the press opened",
      ).toHaveCount(0);
      await expect(
        ranking.selectedRows,
        "no row selected on the Stash page the press opened",
      ).toHaveCount(0);
      await expect(
        page,
        "the Stash page opens with the Base currency and nothing else of the selection",
      ).toHaveURL("/poe1/stash?base=chaos");
    },
  );
});
