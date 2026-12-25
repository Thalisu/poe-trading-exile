import { settleStashItems, startStashPass } from "./backend/leagues";
import { dayZeros } from "./data/day-zero";
import { daily, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";
import { StashPage } from "./pages/stash.page";

test('the Stash page shows its controls, "Rank by" tabs and tables in order, lists PoE 1\'s stash types, and re-ranks the tables by Change over the Window as the trader picks another type, "Up to day" and "Rank by" tab', async ({
  page,
  seedLeague,
}) => {
  const [firstDay, secondDay] = dayZeros(2);
  // Eight League days, so "Up to day" reaches 7.
  const exchange = {
    realm: "poe1",
    listed: 1,
    synced: 1,
    histories: [daily([1, 1, 1, 1, 1, 1, 1, 1])],
  } as const;
  const leagueA = await seedLeague(
    leagueWithItems({
      ...exchange,
      standing: "current",
      start: known(firstDay),
    }),
  );
  const leagueB = await seedLeague(
    leagueWithItems({
      ...exchange,
      standing: "ended",
      start: known(secondDay),
    }),
  );
  const weapons = {
    "stash-weapon-0": daily([1, 1, 1, 2, 2, 2, 2, 2]),
    "stash-weapon-1": daily([1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.5]),
  };
  // No two of A up to day 3, A up to day 7, B up to day 3 and B up to day 7 rank the gems alike.
  const gemsInA = {
    "stash-gem-0": daily([1, 1, 1, 3, 3, 3, 3, 0.5]),
    "stash-gem-1": daily([1, 1, 1, 1.2, 1.2, 1.2, 1.2, 4]),
    "stash-gem-2": daily([1, 1, 1, 0.4, 0.4, 0.4, 0.4, 0.8]),
    "stash-gem-3": daily([1, 1, 1, 0.9, 0.9, 0.9, 0.9, 0.25]),
  };
  const gemsInB = {
    "stash-gem-0": daily([1, 1, 1, 0.7, 0.7, 0.7, 0.7, 1.25]),
    "stash-gem-1": daily([1, 1, 1, 1.1, 1.1, 1.1, 1.1, 0.6]),
    "stash-gem-2": daily([1, 1, 1, 1.4, 1.4, 1.4, 1.4, 2.5]),
    "stash-gem-3": daily([1, 1, 1, 1.6, 1.6, 1.6, 1.6, 0.95]),
  };
  for (const [seed, gems] of [
    [leagueA, gemsInA],
    [leagueB, gemsInB],
  ] as const) {
    await startStashPass({
      seed,
      itemIds: Object.keys(weapons),
      items: Object.keys(gems).map((itemId) => ({ itemId, type: "SkillGem" })),
    });
    await settleStashItems({ seed, histories: weapons });
    await settleStashItems({ seed, type: "SkillGem", histories: gems });
  }
  const unchanged = {
    base: "Divine",
    fewListingsShown: false,
    leagues: [leagueA.name, leagueB.name],
    itemsMatching: "stash-",
  } as const;
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({
    leagues: [leagueA.name, leagueB.name],
    rankBy: leagueA.name,
  });

  await stash.expectSelection({
    ...unchanged,
    type: "Unique Weapon",
    upToDay: 3,
    rankBy: leagueA.name,
    risers: [{ item: "stash-weapon-0", change: "+100%" }],
    fallers: [{ item: "stash-weapon-1", change: "-50%" }],
  });
  await stash.expectControlsThenTabsThenTables();

  const types = ranking.typeSelect.getByRole("option");
  for (const [index, type] of [
    "Unique Weapon",
    "Unique Armour",
    "Unique Accessory",
  ].entries()) {
    await expect(types.nth(index)).toHaveText(type);
  }
  for (const type of ["Skill Gem", "Cluster Jewel", "Base Type"]) {
    await expect(
      ranking.typeSelect.getByRole("option", { name: type, exact: true }),
    ).toBeAttached();
  }
  for (const type of [
    "Currency",
    "Fragment",
    "Oil",
    "Fossil",
    "Resonator",
    "Essence",
    "Divination Card",
    "Delirium Orb",
    "Omen",
    "Tattoo",
    "Artifact",
    "Allflame Ember",
  ]) {
    await expect(
      ranking.typeSelect.getByRole("option", { name: type, exact: true }),
      `the Exchange type ${type} is not a stash type`,
    ).toHaveCount(0);
  }

  await ranking.typeSelect.selectOption({ label: "Skill Gem" });

  await stash.expectSelection({
    ...unchanged,
    type: "Skill Gem",
    upToDay: 3,
    rankBy: leagueA.name,
    risers: [
      { item: "stash-gem-0", change: "+200%" },
      { item: "stash-gem-1", change: "+20%" },
    ],
    fallers: [
      { item: "stash-gem-2", change: "-60%" },
      { item: "stash-gem-3", change: "-10%" },
    ],
  });

  await ranking.upToDay.fill("7");

  await stash.expectSelection({
    ...unchanged,
    type: "Skill Gem",
    upToDay: 7,
    rankBy: leagueA.name,
    risers: [{ item: "stash-gem-1", change: "+300%" }],
    fallers: [
      { item: "stash-gem-3", change: "-75%" },
      { item: "stash-gem-0", change: "-50%" },
      { item: "stash-gem-2", change: "-20%" },
    ],
  });

  await ranking.rankByTab(leagueB.name).click();

  await stash.expectSelection({
    ...unchanged,
    type: "Skill Gem",
    upToDay: 7,
    rankBy: leagueB.name,
    risers: [
      { item: "stash-gem-2", change: "+150%" },
      { item: "stash-gem-0", change: "+25%" },
    ],
    fallers: [
      { item: "stash-gem-1", change: "-40%" },
      { item: "stash-gem-3", change: "-5%" },
    ],
  });
});

test('both Stash tables measure items by a "Listings" column, titled as the average daily listing count over the Window, in place of Volume, and each row holds that average', async ({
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
      histories: [daily([1, 1, 1, 1, 1, 1, 1, 1])],
    }),
  );
  // The Window ends on day 3 by default. No single day's count, sum or eight-day average equals an average over days 0 to 3.
  const histories = {
    "stash-riser": daily(
      [1, 1, 1, 2, 2, 2, 2, 2],
      [12, 30, 50, 60, 200, 200, 200, 200],
    ),
    "stash-faller": daily(
      [1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.5],
      [90, 10, 25, 17, 1, 2, 3, 4],
    ),
  };
  await startStashPass({ seed: league, itemIds: Object.keys(histories) });
  await settleStashItems({ seed: league, histories });
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  for (const [table, item, average] of [
    ["Risers", "stash-riser", "38"],
    ["Fallers", "stash-faller", "35.5"],
  ] as const) {
    await expect(
      ranking.columnHeader(table, "Listings"),
      `${table} says what its Listings column measures`,
    ).toHaveAttribute("title", "Average daily listing count over the Window");
    await expect(
      ranking.columnHeader(table, "Volume"),
      `${table} has no Volume column`,
    ).toHaveCount(0);
    await expect(
      await ranking.cell(table, item, "Listings"),
      `${item} is listed ${average} times a day on average over days 0 to 3`,
    ).toHaveText(average);
  }
});

test('"Show few listings" adds the items averaging under 10 listings a day at the rank their Change gives, each tagged "few listings" and no other item, and turning it off hides them again', async ({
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
  // The floor is on the average over days 0 to 3: the thin items average 9.75, over 10 on one day, and the "at-floor" ones
  // average exactly 10, under it on two.
  const thin = [12, 9, 9, 9];
  const atFloor = [4, 6, 10, 20];
  const histories = {
    "stash-riser": daily([1, 1, 1, 2]),
    "stash-at-floor-riser": daily([1, 1, 1, 1.5], atFloor),
    "stash-thin-riser": daily([1, 1, 1, 4], thin),
    "stash-faller": daily([1, 1, 1, 0.5]),
    "stash-at-floor-faller": daily([1, 1, 1, 0.8], atFloor),
    "stash-thin-faller": daily([1, 1, 1, 0.25], thin),
  };
  await startStashPass({ seed: league, itemIds: Object.keys(histories) });
  await settleStashItems({ seed: league, histories });
  const risers = [
    { item: "stash-riser", change: "+100%" },
    { item: "stash-at-floor-riser", change: "+50%" },
  ];
  const fallers = [
    { item: "stash-faller", change: "-50%" },
    { item: "stash-at-floor-faller", change: "-20%" },
  ];
  const fewListingsHidden = {
    base: "Divine",
    type: "Unique Weapon",
    upToDay: 3,
    fewListingsShown: false,
    rankBy: league.name,
    leagues: [league.name],
    itemsMatching: "stash-",
    risers,
    fallers,
  } as const;
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  await stash.expectSelection(fewListingsHidden);

  await stash.toggleFewListings();

  await stash.expectSelection({
    ...fewListingsHidden,
    fewListingsShown: true,
    risers: [
      { item: "stash-thin-riser", change: "+300%", fewListings: true },
      ...risers,
    ],
    fallers: [
      { item: "stash-thin-faller", change: "-75%", fewListings: true },
      ...fallers,
    ],
  });
  for (const [table, item, rank] of [
    ["Risers", "stash-thin-riser", "1"],
    ["Risers", "stash-riser", "2"],
    ["Fallers", "stash-thin-faller", "1"],
    ["Fallers", "stash-faller", "2"],
  ] as const) {
    await expect(
      await ranking.cell(table, item, "#"),
      `${item} ranks ${rank} in ${table} with the thin items shown`,
    ).toHaveText(rank);
  }

  await stash.toggleFewListings();

  await stash.expectSelection(fewListingsHidden);
});

test('two Stash items of one name are two rows, each with its own Change, and only the one with a variant shows it, "6 links", in a tag beside its name', async ({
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
  const name = "Kaom's Heart";
  await startStashPass({
    seed: league,
    items: [
      { itemId: "1042", type: "UniqueWeapon", name },
      { itemId: "1043", type: "UniqueWeapon", name, variant: "6 links" },
    ],
  });
  await settleStashItems({
    seed: league,
    histories: {
      "1042": daily([1, 1, 1, 1.5]),
      "1043": daily([1, 1, 1, 3]),
    },
  });
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  const rows = ranking.row("Risers", name);
  await expect(rows, `each ${name} has a row of its own`).toHaveCount(2);
  // The rows share their name, so each is known by its rank: the linked one gained more and comes first.
  const linked = rows.nth(0);
  const unlinked = rows.nth(1);
  await expect(
    await ranking.cellOf("Risers", linked, "Change"),
    `the first ${name} has the Change of the one with 6 links`,
  ).toHaveText("+200%");
  await expect(
    await ranking.cellOf("Risers", unlinked, "Change"),
    `the second ${name} has the Change of the one priced as one`,
  ).toHaveText("+50%");
  await expect(
    stash.tags(linked),
    `the ${name} with 6 links is tagged with its variant`,
  ).toHaveText(["6 links"]);
  await ranking.layout.expectRightOnTheSameLine(
    linked.getByRole("rowheader").getByText(name, { exact: true }),
    stash.tags(linked),
  );
  await expect(
    stash.tags(unlinked),
    `the ${name} priced as one has no tag`,
  ).toHaveCount(0);
});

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

test('a Stash item first listed on day 2 is tagged "from day 2" and its Change counts from that day, one listed since Day 0 has no such tag, and the late item\'s overview reads "no data" up to day 2, where its line starts', async ({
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
  const onTime = {
    itemId: "2062",
    type: "UniqueWeapon",
    name: "Voidforge",
  } as const;
  await startStashPass({ seed: league, items: [late, onTime] });
  await settleStashItems({
    seed: league,
    histories: {
      [late.itemId]: daily([1, 1, 2, 3]).slice(2),
      [onTime.itemId]: daily([1, 1, 2, 4]),
    },
  });
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);
  const { overviewPanel } = ranking;

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  await expect(
    stash.tags(ranking.row("Risers", late.name)),
    `${late.name} says the day it was first listed`,
  ).toHaveText(["from day 2"]);
  await expect(
    await ranking.cell("Risers", late.name, "Change"),
    `the Change of ${late.name} counts from day 2`,
  ).toHaveText("+50%");
  await expect(
    await ranking.cell("Risers", onTime.name, "Change"),
    `the Change of ${onTime.name} counts from Day 0`,
  ).toHaveText("+300%");
  await expect(
    stash
      .tags(ranking.row("Risers", onTime.name))
      .filter({ hasText: "from day" }),
    `${onTime.name}, listed since Day 0, has no late tag`,
  ).toHaveCount(0);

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

test('picking a type with no Stash items synced, "Skill Gem", replaces the tables with a note that none are synced for the League yet and why, and picking "Unique Weapon" again brings the ranking back', async ({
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
  const weapons = {
    "stash-riser": daily([1, 1, 1, 2]),
    "stash-faller": daily([1, 1, 1, 0.5]),
  };
  // The pass lists every type up front, so the gem it has not reached yet is stored, with no history.
  await startStashPass({
    seed: league,
    itemIds: Object.keys(weapons),
    items: [{ itemId: "stash-gem", type: "SkillGem" }],
  });
  await settleStashItems({ seed: league, histories: weapons });
  const weaponRanking = {
    base: "Divine",
    type: "Unique Weapon",
    upToDay: 3,
    fewListingsShown: false,
    rankBy: league.name,
    leagues: [league.name],
    itemsMatching: "stash-",
    risers: [{ item: "stash-riser", change: "+100%" }],
    fallers: [{ item: "stash-faller", change: "-50%" }],
  } as const;
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  await stash.expectSelection(weaponRanking);

  await ranking.typeSelect.selectOption({ label: "Skill Gem" });

  await expect(
    ranking.noItemsSyncedNote("Skill Gem", league.name),
    "the trader is told the League has no Skill Gem synced yet",
  ).toBeVisible();
  await expect(
    ranking
      .tablesColumn()
      .getByText(
        "The sync stores Stash items after Exchange items, type by type. Pick another type or league meanwhile.",
        { exact: true },
      ),
    "the trader is told why, and what to do meanwhile",
  ).toBeVisible();
  for (const table of ["Risers", "Fallers"] as const) {
    await expect(
      ranking.table(table),
      `no ${table} table stands beside the note`,
    ).toHaveCount(0);
  }

  await ranking.typeSelect.selectOption({ label: "Unique Weapon" });

  await stash.expectSelection(weaponRanking);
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
