import { settleStashItems, startStashPass } from "./backend/leagues";
import { dayZeros } from "./data/day-zero";
import { daily, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";
import { StashPage } from "./pages/stash.page";

test('clicking a Stash item opens its overview with a line and a coverage lane per League, and its facts give the average daily "Listings" of the League over the listing floor and "–", titled "Under the listing floor", for the one under it', async ({
  page,
  seedLeague,
}) => {
  const [listedDay, thinDay] = dayZeros(2);
  const exchange = {
    realm: "poe1",
    listed: 1,
    synced: 1,
    histories: [daily([1, 1, 1, 1])],
  } as const;
  const listed = await seedLeague(
    leagueWithItems({
      ...exchange,
      standing: "current",
      start: known(listedDay),
    }),
  );
  const thin = await seedLeague(
    leagueWithItems({ ...exchange, standing: "ended", start: known(thinDay) }),
  );
  // The page ignores an overview item whose id is not a number.
  const itemId = "2051";
  const name = "Voidforge";
  // Days 0 to 3 average 38 listings in `listed`, and 9.75 in `thin`, under the floor of 10 though one day is over it.
  for (const [seed, history] of [
    [listed, daily([1, 1.2, 1.5, 2], [12, 30, 50, 60])],
    [thin, daily([1, 1.1, 1.3, 1.5], [12, 9, 9, 9])],
  ] as const) {
    await startStashPass({
      seed,
      items: [{ itemId, type: "UniqueWeapon", name }],
    });
    await settleStashItems({ seed, histories: { [itemId]: history } });
  }
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);
  const { overviewPanel } = ranking;

  await stash.goto({
    leagues: [listed.name, thin.name],
    rankBy: listed.name,
  });
  await ranking.itemRow("Risers", name).click();

  await expect(
    overviewPanel.chartLines(name),
    "the chart draws one line per League",
  ).toHaveCount(2);
  await expect(
    overviewPanel.coverageLanes(name),
    "the chart has one coverage lane per League",
  ).toHaveCount(2);
  for (const league of [listed.name, thin.name]) {
    await expect(
      overviewPanel.coverageLane(name, league),
      `${league} has a coverage lane`,
    ).toBeVisible();
    await expect(
      await overviewPanel.chartLine(name, league),
      `${league} has a line in its lane's colour`,
    ).toBeVisible();
  }

  const amountColumn = overviewPanel.factsColumns(name).last();
  await expect(
    amountColumn,
    "the facts measure the item by its listings",
  ).toHaveText("Listings");
  await expect(
    amountColumn,
    "the facts say what their Listings column measures",
  ).toHaveAttribute("title", "Average daily listing count over the Window");
  await expect(
    overviewPanel.factsColumns(name).filter({ hasText: "Volume" }),
    "the facts have no Volume column",
  ).toHaveCount(0);

  await expect(
    overviewPanel.factsRow(name, listed.name).getByRole("cell").last(),
    "the League over the floor shows its average daily listing count",
  ).toHaveText("38");
  const thinListings = overviewPanel
    .factsRow(name, thin.name)
    .getByRole("cell")
    .last();
  await expect(
    thinListings,
    "the League under the floor shows no listing count",
  ).toHaveText("–");
  await expect(
    thinListings,
    "the League under the floor says why it shows no listing count",
  ).toHaveAttribute("title", "Under the listing floor");
});

test('the overview of a Stash item first listed on day 2 reads "no data" up to day 2, where its line starts', async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 1,
      synced: 1,
      start: known(dayZero),
      histories: [daily([1, 1, 1, 1])],
    }),
  );
  // The page ignores an overview item whose id is not a number.
  const late = {
    itemId: "2061",
    type: "UniqueWeapon",
    name: "Starforge",
  } as const;
  await startStashPass({ seed: league, items: [late] });
  await settleStashItems({
    seed: league,
    histories: {
      [late.itemId]: daily([1, 1, 2, 3]).slice(2),
    },
  });
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);
  const { overviewPanel } = ranking;

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  await ranking.itemRow("Risers", late.name).click();

  const noData = overviewPanel.coverageLaneNoData(late.name, league.name);
  await expect(
    noData,
    `the lane of ${league.name} says it has no data before day 2`,
  ).toHaveText("no data");
  await expect(
    noData,
    'the "no data" stretch says which days it covers',
  ).toHaveAttribute("title", "No data from day 0 to day 1");
  // The Window runs day 0 to 3, so day 2 sits two thirds along the chart's axis.
  const noDataSpan = await overviewPanel.coverageLaneNoDataSpan(
    late.name,
    league.name,
  );
  expect(noDataSpan.from, '"no data" starts on Day 0').toBeCloseTo(0, 1);
  expect(noDataSpan.to, '"no data" ends at day 2').toBeCloseTo(2 / 3, 1);
  expect(
    (await overviewPanel.coverageLaneSpan(late.name, league.name)).from,
    "the lane is drawn from day 2 on",
  ).toBeCloseTo(2 / 3, 1);
  const line = await overviewPanel.chartLineSpan(late.name, league.name);
  expect(line.to, "the line runs to day 3").toBeCloseTo(1, 1);
  expect(
    line.from,
    "the line starts at day 2, never drawn flat from Day 0",
  ).toBeCloseTo(2 / 3, 1);
});

test("a Stash type with more than 200 rising items draws only the top 200 ranks in Risers, and an address whose open item ranks 203rd shows that item's row after them at its own rank, selected, with its overview open", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 1,
      synced: 1,
      start: known(dayZero),
      histories: [daily([1, 1, 1, 1])],
    }),
  );
  // Rank 1 gains 205% and each rank after it one point less. The page ignores an overview item whose id is not a number.
  const ranked = Array.from({ length: 205 }, (_, index) => ({
    itemId: String(3001 + index),
    type: "UniqueWeapon" as const,
    name: `Relic ${String(index + 1).padStart(3, "0")}`,
    history: daily([1, 1, 1, (305 - index) / 100]),
  }));
  await startStashPass({ seed: league, items: ranked });
  await settleStashItems({
    seed: league,
    histories: Object.fromEntries(
      ranked.map(({ itemId, history }) => [itemId, history]),
    ),
  });
  const open = ranked[202];
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({ leagues: [league.name], rankBy: league.name });
  // No click can open a row the page does not draw, so the address names it.
  const address = new URL(page.url());
  address.searchParams.set("item", open.itemId);
  await page.goto(address.toString());

  await expect(
    ranking.rowHeaders("Risers"),
    "Risers draws ranks 1 to 200, then the open item and no other",
  ).toHaveText(
    [...ranked.slice(0, 200), open].map(({ name }) => new RegExp(name)),
  );
  await expect(
    await ranking.cell("Risers", ranked[199].name, "#"),
    "the last row of the top 200 ranks 200th",
  ).toHaveText("200");
  await expect(
    await ranking.cell("Risers", open.name, "#"),
    "the open item keeps its own rank",
  ).toHaveText("203");
  await ranking.expectOverviewOn(
    "Risers",
    open.name,
    "opening an address whose item ranks past the top 200",
  );
});
