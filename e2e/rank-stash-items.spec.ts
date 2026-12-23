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
