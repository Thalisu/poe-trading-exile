import {
  completeStashPass,
  settleStashItems,
  startStashPass,
} from "./backend/leagues";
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

test("pressing \"PoE 2\" on PoE 1's Stash page opens PoE 2's Stash page, marked, which lists PoE 2's stash types and no other and ranks its League's Unique Weapons by Change, and still does once reloaded", async ({
  page,
  withSoleLeagues,
}) => {
  const [dayZero] = dayZeros(1);
  // Named out of rank order, so only a ranking by Change lists the risers this way round.
  const histories = {
    "poe2-stash-0": daily([1, 1, 1, 1.5]),
    "poe2-stash-1": daily([1, 1, 1, 3]),
    "poe2-stash-2": daily([1, 1, 1, 0.8]),
    "poe2-stash-3": daily([1, 1, 1, 0.5]),
  };
  const poe2StashTypes = [
    "Unique Weapons",
    "Unique Armours",
    "Unique Accessories",
    "Unique Flasks",
    "Unique Charms",
    "Unique Jewels",
    "Unique Sanctum Relics",
    "Unique Tablets",
    "Precursor Tablets",
  ];
  const ranking = new RankingPage(page);
  const navbar = new Navbar(ranking);
  const stash = new StashPage(ranking);

  await withSoleLeagues(
    [
      leagueWithItems({
        realm: "poe2",
        standing: "current",
        listed: 1,
        synced: 1,
        start: known(dayZero),
        histories: [daily([1, 1, 1, 1])],
      }),
    ],
    "PoE 2 Stash",
    async ([league]) => {
      await startStashPass({
        seed: league,
        items: Object.keys(histories).map((itemId) => ({
          itemId,
          type: "UniqueWeapons",
        })),
      });
      await settleStashItems({
        seed: league,
        type: "UniqueWeapons",
        histories,
      });
      const poe2Ranking = {
        base: "Divine",
        type: "Unique Weapons",
        upToDay: 3,
        fewListingsShown: false,
        rankBy: league.name,
        leagues: [league.name],
        itemsMatching: "poe2-stash-",
        risers: [
          { item: "poe2-stash-1", change: "+200%" },
          { item: "poe2-stash-0", change: "+50%" },
        ],
        fallers: [
          { item: "poe2-stash-3", change: "-50%" },
          { item: "poe2-stash-2", change: "-20%" },
        ],
      } as const;

      await ranking.goto(undefined, "/poe1/stash");
      await ranking.segment("Realm", "PoE 2").click();

      for (const arrival of ["the switch", "a reload"]) {
        if (arrival === "a reload") await ranking.reload();

        await expect(
          page,
          `the address is PoE 2's Stash page after ${arrival}`,
        ).toHaveURL((url) => url.pathname === "/poe2/stash");
        await navbar.expectRealmSelected("PoE 2");
        await navbar.expectCurrentPage("Stash");
        await expect(
          ranking.typeSelect.getByRole("option"),
          `the Type select lists PoE 2's stash types and no other after ${arrival}`,
        ).toHaveText(poe2StashTypes);
        await stash.expectSelection(poe2Ranking);
      }
    },
  );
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
