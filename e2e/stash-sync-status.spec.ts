import {
  completeStashPass,
  settleStashItems,
  startStashPass,
} from "./backend/leagues";
import { dayZeros } from "./data/day-zero";
import { daily, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";
import { StashPage } from "./pages/stash.page";

test('a League on its first Stash pass reads the pass\'s own "2/3 items synced" on its "Rank by" tab and in the Leagues picker, though its Exchange items are all synced, and ranks the settled items under a note that it is still syncing', async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  // The Exchange items are done and of another total, so a count of them would not read "2/3".
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(dayZero),
      histories: Array.from({ length: 4 }, () => daily([1, 1, 1, 1])),
      dataChangedAt: new Date(),
    }),
  );
  await startStashPass({
    seed: league,
    itemIds: ["stash-riser", "stash-faller", "stash-unsettled"],
  });
  await settleStashItems({
    seed: league,
    histories: {
      "stash-riser": daily([1, 1, 1, 2]),
      "stash-faller": daily([1, 1, 1, 0.5]),
    },
  });
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  await expect(
    ranking.rankByTabSync(league.name),
    "the tab counts the Stash items the pass has settled",
  ).toHaveText("2/3 items synced");
  const picker = await ranking.openLeagues();
  await expect(
    picker.getByRole("checkbox", { name: league.name, exact: true }),
    "the Leagues picker counts the Stash items the pass has settled",
  ).toHaveAccessibleDescription("2/3 items synced");
  await page.keyboard.press("Escape");

  await stash.expectSelection({
    base: "Divine",
    type: "Unique Weapon",
    upToDay: 3,
    fewListingsShown: false,
    rankBy: league.name,
    leagues: [league.name],
    itemsMatching: "stash-",
    risers: [{ item: "stash-riser", change: "+100%" }],
    fallers: [{ item: "stash-faller", change: "-50%" }],
  });
  const incomplete = ranking.stillSyncingNote(league.name);
  await expect(
    incomplete,
    "the trader is told the ranking is partial",
  ).toBeVisible();
  await ranking.layout.expectAboveTables(incomplete);
});

test('a Stash page open during its League\'s first Stash pass offers "Show new data" once the pass settles its last item, and pressing it ranks that item too and removes the note that the League is still syncing', async ({
  page,
  withSoleLeagues,
}) => {
  // A poll period passes on top of the page load.
  test.setTimeout(60_000);
  const [dayZero] = dayZeros(1);
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  // The offer covers the whole Realm, so another flow's League stored meanwhile would bring it up too.
  await withSoleLeagues(
    [
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 1,
        synced: 1,
        start: known(dayZero),
        histories: [daily([1, 1, 1, 1])],
        dataChangedAt: new Date(),
      }),
    ],
    "first Stash pass",
    async ([league]) => {
      await startStashPass({
        seed: league,
        itemIds: ["stash-riser", "stash-faller", "stash-last"],
      });
      await settleStashItems({
        seed: league,
        histories: {
          "stash-riser": daily([1, 1, 1, 2]),
          "stash-faller": daily([1, 1, 1, 0.5]),
        },
      });

      await stash.goto({ leagues: [league.name], rankBy: league.name });

      await expect(ranking.rowHeaders("Risers")).toHaveText([/stash-riser/]);
      await expect(ranking.rowHeaders("Fallers")).toHaveText([/stash-faller/]);
      await expect(ranking.stillSyncingNote(league.name)).toBeVisible();
      await expect(
        ranking.newDataNotice,
        "nothing newer is offered before the pass stores more",
      ).toHaveCount(0);

      await settleStashItems({
        seed: league,
        histories: { "stash-last": daily([1, 1, 1, 3]) },
      });
      await completeStashPass({ seed: league, at: new Date() });

      // The page polls the sync status every 10 seconds, so the offer lands within one poll and a margin.
      await ranking.showNewDataButton.click({ timeout: 20_000 });

      await expect(
        ranking.rowHeaders("Risers"),
        "the item settled after the page loaded is ranked by its Change",
      ).toHaveText([/stash-last/, /stash-riser/]);
      await expect(
        await ranking.cell("Risers", "stash-last", "Change"),
      ).toHaveText("+200%");
      await expect(ranking.rowHeaders("Fallers")).toHaveText([/stash-faller/]);
      await expect(
        ranking.stillSyncingNote(league.name),
        "the ranking is no longer called incomplete",
      ).toHaveCount(0);
    },
  );
});

test('current Leagues past their first full Stash pass read how long ago that pass ended on their "Rank by" tabs, "Updated 5 h ago" and "Updated 2 d ago", whatever the age of their Exchange data, and neither is called incomplete, though one is already on its next pass', async ({
  page,
  seedLeague,
}) => {
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
  const [settledDay, refreshingDay] = dayZeros(2);
  const exchange = {
    realm: "poe1",
    standing: "current",
    listed: 1,
    synced: 1,
    histories: [daily([1, 1, 1, 1])],
  } as const;
  const settled = await seedLeague(
    leagueWithItems({
      ...exchange,
      start: known(settledDay),
      dataChangedAt: hoursAgo(9.5),
    }),
  );
  const refreshing = await seedLeague(
    leagueWithItems({
      ...exchange,
      start: known(refreshingDay),
      dataChangedAt: hoursAgo(1.5),
    }),
  );
  const itemIds = ["stash-riser", "stash-faller"];
  const faller = daily([1, 1, 1, 0.5]);
  // Each pass ends half a unit past the age its tab reads, so the time the flow takes never turns it over.
  // The riser's Change differs by League, so it tells whose ranking the tables hold.
  for (const [seed, riser, at] of [
    [settled, daily([1, 1, 1, 2]), hoursAgo(5.5)],
    [refreshing, daily([1, 1, 1, 3]), hoursAgo(2.5 * 24)],
  ] as const) {
    await startStashPass({ seed, itemIds });
    await settleStashItems({
      seed,
      histories: { "stash-riser": riser, "stash-faller": faller },
    });
    await completeStashPass({ seed, at });
  }
  await startStashPass({ seed: refreshing, itemIds });
  await settleStashItems({
    seed: refreshing,
    histories: { "stash-faller": faller },
  });
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({
    leagues: [settled.name, refreshing.name],
    rankBy: settled.name,
  });

  for (const [league, riserChange] of [
    [settled, "+100%"],
    [refreshing, "+200%"],
  ] as const) {
    await ranking.rankByTab(league.name).click();
    await expect(
      await ranking.cell("Risers", "stash-riser", "Change"),
      `the tables rank ${league.name}`,
    ).toHaveText(riserChange);

    await expect(
      ranking.rankByTabSync(settled.name),
      "the tab counts from the end of the League's last full Stash pass",
    ).toHaveText("Updated 5 h ago");
    await expect(
      ranking.rankByTabSync(refreshing.name),
      "the tab keeps the age of the last full Stash pass while the next one runs",
    ).toHaveText("Updated 2 d ago");
    await expect(
      ranking.stillSyncingNote(league.name),
      `the ranking of ${league.name} is not called incomplete`,
    ).toHaveCount(0);
  }
});
