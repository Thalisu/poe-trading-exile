import {
  changeLeagueData,
  markItemSynced,
  realmLeagueNames,
  recordRealmListing,
  settleStashItems,
  startStashPass,
} from "./backend/leagues";
import { dayZeros } from "./data/day-zero";
import {
  corePair,
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { CardsPage } from "./pages/cards.page";
import { Navbar } from "./pages/navbar.page";
import { RankingPage } from "./pages/ranking.page";

// The flows here share the local database's Realms; running them in order keeps one flow's seed out of another's answer.
test.describe.configure({ mode: "default" });

test("a first open with no League synced for the Realm says the first sync starts within 8 hours in place of the tables, under a navbar that still opens the Cards page and the other Realm", async ({
  page,
  withEmptyRealm,
}) => {
  const ranking = new RankingPage(page);
  const navbar = new Navbar(ranking);
  const cards = new CardsPage(page);

  // The ranking flows seed poe1 too, so it is emptied only once their seeds are gone, and stays closed to new seeds while the page renders.
  await withEmptyRealm("poe1", async () => {
    // Other worktrees' runs share the local database; a League written into the Realm meanwhile stops the flow here, not on the screen.
    expect(
      await realmLeagueNames("poe1"),
      "the Realm still held Leagues after it was emptied",
    ).toEqual([]);

    await ranking.goto();

    await expect(ranking.controls).toBeVisible();
    await expect(ranking.table("Risers")).toHaveCount(0);
    await expect(ranking.table("Fallers")).toHaveCount(0);
    await expect(ranking.noLeagueSynced).toBeVisible();
    await ranking.layout.expectUnderNavbar(
      ranking.noLeagueSynced,
      "the note that no League is synced",
    );

    await navbar.pageLink("Cards").click();
    await expect(page).toHaveURL((url) => url.pathname === "/poe1/cards");
    await expect(
      cards.heading,
      "the Cards link opens the Cards page with no League synced",
    ).toBeVisible();
    await navbar.expectCurrentPage("Cards");

    await navbar.pageLink("Exchange").click();
    await expect(
      ranking.noLeagueSynced,
      "the Exchange link opens the empty Exchange page again",
    ).toBeVisible();
    await navbar.expectCurrentPage("Exchange");

    // Other flows seed PoE 2 meanwhile, so only its address and the navbar are this flow's to read.
    await ranking.segment("Realm", "PoE 2").click();
    await expect(
      page,
      "the Realm switch opens PoE 2 from the empty Exchange page",
    ).toHaveURL((url) => url.pathname === "/poe2");
    await navbar.expectRealmSelected("PoE 2");
    await navbar.expectCurrentPage("Exchange");
  });
});

test("a League still filling shows its items synced on its tab and in the Leagues picker, rising live as a sync run stores more, and ranks what it has under a note that it is still syncing", async ({
  page,
  withSoleLeagues,
}) => {
  const ranking = new RankingPage(page);
  const [dayZero] = dayZeros(1);

  const fillingSeed = leagueWithItems({
    realm: "poe1",
    standing: "current",
    listed: 5,
    synced: 2,
    start: known(dayZero),
    histories: oneRiserOneFaller,
  });
  await withSoleLeagues([fillingSeed], "filling", async ([filling]) => {
    const incomplete = page
      .getByText(`Ranking incomplete: ${filling.name} is still syncing.`, {
        exact: true,
      })
      .filter({ visible: true });

    await ranking.goto();

    await expect(ranking.rankByTabSync(filling.name)).toHaveText(
      "2/5 items synced",
    );
    const picker = await ranking.openLeagues();
    await expect(
      picker.getByRole("checkbox", { name: filling.name, exact: true }),
    ).toHaveAccessibleDescription("2/5 items synced");
    await page.keyboard.press("Escape");

    await expect(incomplete).toBeVisible();
    await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
    await ranking.layout.expectAboveTables(incomplete);

    await markItemSynced({
      realm: "poe1",
      name: filling.name,
      itemId: "item-2",
      at: new Date(),
    });

    // The page polls the sync status every 10 seconds, so the risen count lands within one poll and a margin.
    await expect(ranking.rankByTabSync(filling.name)).toHaveText(
      "3/5 items synced",
      { timeout: 20_000 },
    );
  });
});

test("a Stash pass under way beside a League's Exchange items leaves the items synced on its tab and in the Leagues picker counting Exchange items only, and Stash items stored while the page is open neither move that count nor bring the new-data notice", async ({
  page,
  withSoleLeagues,
}) => {
  const ranking = new RankingPage(page);
  // Up to two poll periods pass on top of the page load.
  test.setTimeout(60_000);
  const [dayZero] = dayZeros(1);
  // Two days past the Exchange history, so the Stash holds the League's newest day.
  const stashHistory = daily([1, 1.1, 1.2, 1.3, 1.4, 1.5]);

  const fillingSeed = leagueWithItems({
    realm: "poe1",
    standing: "current",
    listed: 5,
    synced: 2,
    start: known(dayZero),
    histories: oneRiserOneFaller,
    dataChangedAt: new Date(Date.now() - 60 * 60_000),
  });
  await withSoleLeagues([fillingSeed], "filling", async ([filling]) => {
    await startStashPass({
      seed: filling,
      itemIds: Array.from({ length: 6 }, (_, index) => `stash-${index}`),
    });
    await settleStashItems({
      seed: filling,
      histories: { "stash-0": stashHistory },
    });

    await ranking.goto();

    const tabSync = ranking.rankByTabSync(filling.name);
    const pickerEntry = (await ranking.openLeagues()).getByRole("checkbox", {
      name: filling.name,
      exact: true,
    });
    await expect(tabSync).toHaveText("2/5 items synced");
    await expect(pickerEntry).toHaveAccessibleDescription("2/5 items synced");

    await settleStashItems({
      seed: filling,
      histories: { "stash-1": stashHistory, "stash-2": stashHistory },
    });
    await ranking.waitForSyncPollApplied();

    await expect(ranking.newDataNotice).toHaveCount(0);
    await expect(tabSync).toHaveText("2/5 items synced");
    await expect(pickerEntry).toHaveAccessibleDescription("2/5 items synced");
  });
});

test("a sync cut short leaves the captured items ranked and the tab at its last items-synced count across polls, and a League whose Core pair is not read yet, like one whose Day 0 is still awaited, waits for its first day of history in place of the tables", async ({
  page,
  seedLeague,
  withSoleLeagues,
}) => {
  const ranking = new RankingPage(page);
  // Up to two poll periods pass on top of the page loads.
  test.setTimeout(60_000);
  const [dayZero] = dayZeros(1);

  const cutShortSeed = leagueWithItems({
    realm: "poe1",
    standing: "current",
    listed: 5,
    synced: 2,
    start: known(dayZero),
    histories: oneRiserOneFaller,
  });
  await withSoleLeagues([cutShortSeed], "cut-short", async ([cutShort]) => {
    await ranking.goto();

    await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
    await expect(ranking.itemRow("Fallers", "item-1")).toBeVisible();
    await expect(ranking.rankByTabSync(cutShort.name)).toHaveText(
      "2/5 items synced",
    );

    await ranking.waitForSyncPollApplied();

    await expect(ranking.rankByTabSync(cutShort.name)).toHaveText(
      "2/5 items synced",
    );
    await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
    await expect(ranking.itemRow("Fallers", "item-1")).toBeVisible();

    const corePairUnread = await seedLeague(
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 3,
        synced: 0,
      }),
    );
    const dayZeroAwaited = await seedLeague(
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 3,
        synced: 0,
        start: { kind: "awaiting-day-zero", corePair },
      }),
    );

    for (const [state, waiting] of [
      ["Core pair is not read yet", corePairUnread],
      ["Day 0 is still awaited", dayZeroAwaited],
    ] as const) {
      await test.step(`a League whose ${state} waits for its first day of history`, async () => {
        const waitingNote = ranking
          .tablesColumn()
          .getByText(`Waiting for ${waiting.name}'s first day of history.`, {
            exact: true,
          });

        await ranking.goto({ leagues: [waiting.name], rankBy: waiting.name });

        await expect(ranking.rankByTab(waiting.name)).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(ranking.table("Risers")).toHaveCount(0);
        await expect(ranking.table("Fallers")).toHaveCount(0);
        await expect(waitingNote).toBeVisible();
        await ranking.layout.expectUnderNavbar(
          waitingNote,
          `the note that ${waiting.name} waits for its first day`,
        );
      });
    }
  });
});

test("a fully synced current League's tab drops the items-synced label and reads how old its data is, in minutes, then hours past 60 minutes, then days past 24 hours, while the tabs of an ended League and of a current League whose data never changed read no age", async ({
  page,
  seedLeague,
}) => {
  const ranking = new RankingPage(page);
  const minute = 60_000;
  const [currentDay, endedDay] = dayZeros(2);
  const fullySyncedCurrent = {
    realm: "poe1",
    standing: "current",
    listed: 2,
    synced: 2,
    start: known(currentDay),
    histories: oneRiserOneFaller,
  } as const;
  const live = await seedLeague(
    leagueWithItems({
      ...fullySyncedCurrent,
      dataChangedAt: new Date(Date.now() - 5 * minute),
    }),
  );
  const neverChanged = await seedLeague(leagueWithItems(fullySyncedCurrent));
  const ended = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(endedDay),
      histories: oneRiserOneFaller,
      dataChangedAt: new Date(Date.now() - 5 * minute),
    }),
  );

  await ranking.goto({
    leagues: [live.name, neverChanged.name, ended.name],
    rankBy: live.name,
  });

  await expect(ranking.rankByTabSync(live.name)).toHaveText(
    "Updated 5 min ago",
  );
  await expect(ranking.rankByTab(live.name)).not.toContainText("items synced");
  await expect(ranking.rankByTab(ended.name)).toBeVisible();
  await expect(ranking.rankByTabSync(ended.name)).toHaveCount(0);
  await expect(ranking.rankByTab(neverChanged.name)).toBeVisible();
  await expect(ranking.rankByTabSync(neverChanged.name)).toHaveCount(0);

  await changeLeagueData({
    realm: "poe1",
    name: live.name,
    at: new Date(Date.now() - 3 * 60 * minute),
  });

  // The page polls the sync status every 10 seconds, so the new age lands within one poll and a margin.
  await expect(ranking.rankByTabSync(live.name)).toHaveText("Updated 3 h ago", {
    timeout: 20_000,
  });
  await expect(ranking.rankByTabSync(neverChanged.name)).toHaveCount(0);

  await changeLeagueData({
    realm: "poe1",
    name: live.name,
    at: new Date(Date.now() - 2 * 24 * 60 * minute),
  });

  await expect(ranking.rankByTabSync(live.name)).toHaveText("Updated 2 d ago", {
    timeout: 20_000,
  });
});

test('a PoE 2 League poe.ninja no longer lists stays in the Leagues picker under "Ended", and ranking by it still shows the risers and fallers captured before it was dropped', async ({
  page,
  withSoleLeagues,
}) => {
  const ranking = new RankingPage(page);
  const anHour = 60 * 60 * 1000;
  const [stillListedDay, droppedDay] = dayZeros(2);
  const listing = [
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(droppedDay),
      histories: oneRiserOneFaller,
      dataChangedAt: new Date(Date.now() - anHour),
    }),
    // The same items moving the other way, so the tables tell which League ranks them.
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(stillListedDay),
      histories: [daily([1, 0.9, 0.8, 0.75]), daily([1, 1.1, 1.2, 1.3])],
      dataChangedAt: new Date(Date.now() - anHour),
    }),
  ] as const;

  // Recording a listing marks every unnamed League of the Realm ended, so poe2 is emptied and held while this flow records one.
  await withSoleLeagues(listing, "listing", async ([dropped, stillListed]) => {
    await recordRealmListing({ realm: "poe2", current: [stillListed.name] });

    await ranking.goto();
    await ranking.segment("Realm", "PoE 2").click();
    await expect(ranking.rankByTab(stillListed.name)).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const picker = await ranking.openLeagues();
    const ended = ranking.leaguesGroup(picker, "Ended");
    const current = ranking.leaguesGroup(picker, "Current");
    await expect(
      ended.getByRole("checkbox", { name: dropped.name, exact: true }),
    ).toBeVisible();
    await expect(
      current.getByRole("checkbox", { name: stillListed.name, exact: true }),
    ).toBeVisible();
    await expect(
      current.getByRole("checkbox", { name: dropped.name, exact: true }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");

    await ranking.rankByTab(dropped.name).click();

    await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/]);
    await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-1/]);
    await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
      "+100%",
    );
    await expect(await ranking.cell("Fallers", "item-1", "Change")).toHaveText(
      "-50%",
    );
  });
});
