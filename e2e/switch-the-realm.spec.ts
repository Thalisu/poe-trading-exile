import { dayZeros } from "./data/day-zero";
import {
  chaosAtAHundredthOver,
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { Navbar } from "./pages/navbar.page";
import { holdPageRequest } from "./pages/page-requests";
import { expectAddressOnExchangePage } from "./pages/address";
import { rankInChaosWithLowVolumeUpTo } from "./pages/ranking.flows";
import { RankingPage } from "./pages/ranking.page";
import { settleStashItems, startStashPass } from "./backend/leagues";
import { StashPage } from "./pages/stash.page";
import { realmPagePath } from "@/lib/site/realm-pages";
import { CardsPage } from "./pages/cards.page";

test("switching the Realm to PoE 2 resets the Leagues to its current and previous ones ranked by the current one, lists its types and ranks its items", async ({
  page,
  seedLeague,
  withSoleLeagues,
}) => {
  const [currentDay, previousDay] = dayZeros(2);
  const poe1Current = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(currentDay),
      histories: oneRiserOneFaller,
      itemPrefix: "poe1-item",
    }),
  );
  const poe1Previous = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(previousDay),
      histories: oneRiserOneFaller,
      itemPrefix: "poe1-item",
    }),
  );
  const poe2 = [
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(currentDay),
      histories: oneRiserOneFaller,
      itemPrefix: "poe2-item",
    }),
    leagueWithItems({
      realm: "poe2",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(previousDay),
      histories: oneRiserOneFaller,
      itemPrefix: "poe2-item",
    }),
  ] as const;
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);

  await withSoleLeagues(
    poe2,
    "PoE 2 default",
    async ([poe2Current, poe2Previous]) => {
      await ranking.goto();

      await navbar.realm("PoE 2").click();

      await expect(ranking.activeRankByTab()).toHaveAccessibleName(
        poe2Current.name,
      );

      const leagues = await ranking.openLeagues();
      await expect(
        leagues.getByRole("checkbox", { name: poe2Current.name, exact: true }),
      ).toBeChecked();
      await expect(
        leagues.getByRole("checkbox", { name: poe2Previous.name, exact: true }),
      ).toBeChecked();
      await expect(
        leagues.getByRole("checkbox", { checked: true }),
      ).toHaveCount(2);
      await expect(
        leagues.getByRole("checkbox", { name: poe1Current.name, exact: true }),
      ).toHaveCount(0);
      await expect(
        leagues.getByRole("checkbox", { name: poe1Previous.name, exact: true }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");

      await expect(
        ranking.typeSelect.getByRole("option", { name: "Runes", exact: true }),
      ).toBeAttached();
      await expect(
        ranking.typeSelect.getByRole("option", {
          name: "Soul Cores",
          exact: true,
        }),
      ).toBeAttached();
      await expect(
        ranking.typeSelect.getByRole("option", {
          name: "Divination Card",
          exact: true,
        }),
      ).toHaveCount(0);

      // A full list of rows, so no PoE 1 item survives whichever PoE 1 Leagues the fresh visit ranked.
      await expect(ranking.table("Risers").getByRole("rowheader")).toHaveText([
        /poe2-item-0/,
      ]);
      await expect(ranking.table("Fallers").getByRole("rowheader")).toHaveText([
        /poe2-item-1/,
      ]);
    },
  );
});

test('switching the Realm to PoE 2 from a PoE 1 page on Chaos, "Up to day" past PoE 2\'s Leagues, low volume shown, Divination Card and an open overview keeps Chaos and low volume, bounds "Up to day" to PoE 2\'s longest default League, opens its default type and Leagues and closes the overview', async ({
  page,
  seedLeague,
  withSoleLeagues,
}) => {
  const [poe1Day, poe2CurrentDay, poe2PreviousDay] = dayZeros(3);
  // Nine League days, so "Up to day" reaches 7, past PoE 2's longest default League.
  const poe1League = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(poe1Day),
      types: ["DivinationCard", "DivinationCard"],
      histories: [
        daily([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2]),
        daily([1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6, 0.5]),
      ],
      secondaryHistory: chaosAtAHundredthOver(9),
    }),
  );
  // PoE 2 holds items under the same ids as PoE 1's, so an overview carried over the switch would reopen on item-0.
  // Its current League runs to League day 5, its previous one to day 3: day 5 is the bound. item-2 trades under the
  // volume floor, so it ranks only while low volume is shown.
  const poe2 = [
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 3,
      synced: 3,
      start: known(poe2CurrentDay),
      histories: [
        daily([1, 1.2, 1.5, 2, 2.5, 3]),
        daily([1, 0.9, 0.7, 0.5, 0.4, 0.25]),
        daily([1, 1, 1, 1, 1, 1.1], 5),
      ],
      secondaryHistory: chaosAtAHundredthOver(6),
    }),
    leagueWithItems({
      realm: "poe2",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(poe2PreviousDay),
      histories: oneRiserOneFaller,
    }),
  ] as const;
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);

  await withSoleLeagues(
    poe2,
    "PoE 2 default",
    async ([poe2Current, poe2Previous]) => {
      await ranking.goto({
        leagues: [poe1League.name],
        rankBy: poe1League.name,
      });

      await rankInChaosWithLowVolumeUpTo(page, ranking, 7);
      await ranking.typeSelect.selectOption({ label: "Divination Card" });
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("type") === "DivinationCard",
      );
      await ranking.itemRow("Risers", "item-0").click();
      await ranking.expectOverviewOn("Risers", "item-0", "opening item-0");

      await navbar.realm("PoE 2").click();

      await expect(page).toHaveURL((url) => url.pathname === "/poe2");
      expectAddressOnExchangePage(page, "poe2", "switching the Realm");
      await expect(navbar.realm("PoE 2")).toBeChecked();
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await ranking.expectSelection({
        base: "Chaos",
        upToDay: 5,
        lowVolumeShown: true,
        rankBy: poe2Current.name,
        leagues: [poe2Current.name, poe2Previous.name],
        itemsMatching: "item-",
        risers: [
          { item: "item-0", change: "+200%" },
          { item: "item-2", change: "+10%", lowVolume: true },
        ],
        fallers: [{ item: "item-1", change: "-75%" }],
      });
      await expect(page.getByRole("complementary")).toHaveCount(0);
      await expect(ranking.selectedRows).toHaveCount(0);
    },
  );
});

test('switching the Realm to PoE 2 and back to PoE 1 opens the Exchange page of each, marked in the navbar, with Chaos, "Up to day" 2 and low volume shown as they were, Currency kept where it was asked for and PoE 2\'s Runes opening PoE 1 on Currency', async ({
  page,
  withSoleLeagues,
}) => {
  const [poe1Day, poe2Day] = dayZeros(2);
  // Four League days in each Realm, so both hold "Up to day" 2 and neither opens on it: the default is day 3. item-2 trades
  // under the volume floor, so it ranks only while low volume is shown. item-3 is of another type than Currency in each
  // Realm, Essence and Runes, so it ranks only if a switch opens on that type.
  const poe1 = [
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(poe1Day),
      types: ["Currency", "Currency", "Currency", "Essence"],
      histories: [
        ...oneRiserOneFaller,
        daily([1, 1, 1.1, 1.4], 5),
        daily([1, 1.3, 1.6, 1.9]),
      ],
      itemPrefix: "poe1-item",
      secondaryHistory: chaosAtAHundredthOver(4),
    }),
  ] as const;
  const poe2 = [
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(poe2Day),
      types: ["Currency", "Currency", "Currency", "Runes"],
      histories: [
        daily([1, 2, 3, 4]),
        daily([1, 0.8, 0.6, 0.4]),
        daily([1, 1, 1.2, 1.5], 5),
        daily([1, 1.3, 1.6, 1.9]),
      ],
      itemPrefix: "poe2-item",
      secondaryHistory: chaosAtAHundredthOver(4),
    }),
  ] as const;
  const settings = {
    base: "Chaos",
    upToDay: 2,
    lowVolumeShown: true,
    itemsMatching: "item-",
  } as const;
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);

  // Both Realms are held alone, since each switch opens the Realm's default Leagues and another flow's could take them
  // over; PoE 1 first, as every flow takes the PoE 1 lock before the PoE 2 one.
  await withSoleLeagues(poe1, "PoE 1 default", ([poe1League]) =>
    withSoleLeagues(poe2, "PoE 2 default", async ([poe2League]) => {
      await ranking.goto();

      // Each change writes the address the next one builds on, so each waits for its own to land first.
      await ranking.segment("Base currency", "Chaos").click();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("base") === "chaos",
      );
      await ranking.upToDay.fill("2");
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("upTo") === "2",
      );
      await ranking.toggleLowVolume();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("lowVolume") === "shown",
      );
      // Currency is also what each Realm opens on, so it is picked back from Essence to be asked for.
      await ranking.typeSelect.selectOption({ label: "Essence" });
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("type") === "Essence",
      );
      await ranking.typeSelect.selectOption({ label: "Currency" });
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("type") === "Currency",
      );

      await navbar.realm("PoE 2").click();

      await expect(page).toHaveURL((url) => url.pathname === "/poe2");
      expect(
        new URL(page.url()).searchParams.get("type"),
        "PoE 2's address still asks for the type picked on PoE 1",
      ).toBe("Currency");
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await navbar.expectRealmSelected("PoE 2");
      await navbar.expectCurrentPage("Exchange");
      await ranking.expectSelection({
        ...settings,
        rankBy: poe2League.name,
        leagues: [poe2League.name],
        risers: [
          { item: "poe2-item-0", change: "+200%" },
          { item: "poe2-item-2", change: "+20%", lowVolume: true },
        ],
        fallers: [{ item: "poe2-item-1", change: "-40%" }],
      });

      await ranking.typeSelect.selectOption({ label: "Runes" });
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("type") === "Runes",
      );

      await navbar.realm("PoE 1").click();

      await expect(page).toHaveURL((url) => url.pathname === "/poe1");
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await navbar.expectRealmSelected("PoE 1");
      await navbar.expectCurrentPage("Exchange");
      await ranking.expectSelection({
        ...settings,
        rankBy: poe1League.name,
        leagues: [poe1League.name],
        risers: [
          { item: "poe1-item-0", change: "+50%" },
          { item: "poe1-item-2", change: "+10%", lowVolume: true },
        ],
        fallers: [{ item: "poe1-item-1", change: "-30%" }],
      });
    }),
  );
});

test("pressing \"PoE 2\" selects it at once and shows PoE 1's page as busy until PoE 2's page arrives", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(dayZero),
      histories: oneRiserOneFaller,
    }),
  );
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);
  await ranking.goto({ leagues: [league.name], rankBy: league.name });
  const poe2Page = await holdPageRequest(page, "/poe2");

  await navbar.realm("PoE 2").click();

  await poe2Page.untilAsked();
  await navbar.expectRealmSelected("PoE 2");
  await expect(
    navbar.underNavbar,
    "the page is announced as busy while PoE 2's is on its way",
  ).toHaveAttribute("aria-busy", "true");
  await expect(
    navbar.underNavbar,
    "the page is dimmed while PoE 2's is on its way",
  ).not.toHaveCSS("opacity", "1");
  await expect(
    ranking.controls,
    "PoE 1's ranking controls stay on screen while PoE 2's page is on its way",
  ).toBeVisible();
  expectAddressOnExchangePage(
    page,
    "poe1",
    "pressing PoE 2 with its page still on its way",
  );

  poe2Page.release();

  await expect(page).toHaveURL((url) => url.pathname === "/poe2");
  await expect(
    navbar.underNavbar,
    "the page is no longer announced as busy once PoE 2's has arrived",
  ).toHaveAttribute("aria-busy", "false");
  await expect(
    navbar.underNavbar,
    "the page is no longer dimmed once PoE 2's has arrived",
  ).toHaveCSS("opacity", "1");
  await navbar.expectRealmSelected("PoE 2");
});

test('pressing "PoE 2" while the pick of Chaos as Base currency is still on its way opens PoE 2\'s Exchange page in Chaos', async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const inBothCurrencies = {
    standing: "current",
    listed: 2,
    synced: 2,
    start: known(dayZero),
    histories: oneRiserOneFaller,
    secondaryHistory: chaosAtAHundredthOver(4),
  } as const;
  const league = await seedLeague(
    leagueWithItems({ ...inBothCurrencies, realm: "poe1" }),
  );
  // Seeded once PoE 1 is held, so every flow takes the PoE 1 lock before the PoE 2 one and none waits on the other.
  await seedLeague(
    leagueWithItems({
      ...inBothCurrencies,
      realm: "poe2",
      itemPrefix: "poe2-item",
    }),
  );
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);
  await ranking.goto({ leagues: [league.name], rankBy: league.name });
  const chaosRanking = await holdPageRequest(page, "/poe1");

  await ranking.segment("Base currency", "Chaos").click();
  await chaosRanking.untilAsked();
  await navbar.realm("PoE 2").click();

  await expect(page).toHaveURL((url) => url.pathname === "/poe2");
  expect(
    new URL(page.url()).searchParams.get("base"),
    "PoE 2's address asks for the Base currency picked on PoE 1 just before the switch",
  ).toBe("chaos");
  await expect(
    ranking.segment("Base currency", "Chaos"),
    "PoE 2's Base currency control reads Chaos",
  ).toBeChecked();
});

test('typing 7 in "Up to day" and pressing "PoE 2" at once opens PoE 2\'s Exchange page ranked up to day 7', async ({
  page,
  seedLeague,
  withSoleLeagues,
}) => {
  const [dayZero] = dayZeros(1);
  // Nine League days in each Realm, so both hold "Up to day" 7 and neither opens on it: the default is day 3.
  const nineDays = {
    standing: "current",
    listed: 2,
    synced: 2,
    start: known(dayZero),
    histories: [
      daily([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2]),
      daily([1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6, 0.5]),
    ],
  } as const;
  const poe1League = await seedLeague(
    leagueWithItems({ ...nineDays, realm: "poe1" }),
  );
  const poe2 = [leagueWithItems({ ...nineDays, realm: "poe2" })] as const;
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);

  await withSoleLeagues(poe2, "PoE 2 default", async () => {
    await ranking.goto({
      leagues: [poe1League.name],
      rankBy: poe1League.name,
    });
    // Never released: PoE 1's page up to day 7 cannot arrive before the press, however fast the server is.
    await holdPageRequest(page, "/poe1");

    await ranking.upToDay.fill("7");
    await navbar.realm("PoE 2").click();

    await expect(page).toHaveURL((url) => url.pathname === "/poe2");
    expect(
      new URL(page.url()).searchParams.get("upTo"),
      'PoE 2\'s address asks for the "Up to day" typed on PoE 1 just before the switch',
    ).toBe("7");
    await expect(ranking.upToDay, 'PoE 2\'s "Up to day" reads 7').toHaveValue(
      "7",
    );
    await expect(
      ranking.columnHeader("Risers", "Day 0–7"),
      "PoE 2's Risers are ranked over the Window up to day 7",
    ).toBeVisible();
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
  const navbar = new Navbar(page);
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
      await navbar.realm("PoE 2").click();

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

test('pressing "PoE 2" on PoE 1\'s Cards page in Chaos, its address still holding a type, an "Up to day" and low volume shown, selects it at once and shows the page as busy, then opens PoE 2\'s Exchange page, marked and with no Cards in the navbar, at its defaults in Chaos', async ({
  page,
  withSoleLeagues,
}) => {
  const [currentDay, previousDay] = dayZeros(2);
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);
  const cards = new CardsPage(page);

  // Every setting left in the Cards address would show if it crossed over: the current League runs to League day 7 and its
  // items move again on day 7, item-2 trades under the volume floor, and item-3 is the one item of the type left behind.
  // Chaos stays at a hundredth of a Divine, so the Chaos Base currency ranks them.
  const poe2 = [
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(currentDay),
      types: ["Currency", "Currency", "Currency", "Runes"],
      histories: [
        daily([1, 1, 1, 2, 2, 2, 2, 3]),
        daily([1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.25]),
        daily([1, 1, 1, 1.1, 1.1, 1.1, 1.1, 1.2], 5),
        daily([1, 1, 1, 1.5, 1.5, 1.5, 1.5, 2.5]),
      ],
      secondaryHistory: daily([0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01]),
    }),
    leagueWithItems({
      realm: "poe2",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(previousDay),
      histories: oneRiserOneFaller,
      secondaryHistory: daily([0.01, 0.01, 0.01, 0.01]),
    }),
  ] as const;

  await withSoleLeagues(
    poe2,
    "PoE 2 default",
    async ([poe2Current, poe2Previous]) => {
      const cardsAddress = `${realmPagePath({ realm: "poe1", page: "cards" })}?base=chaos&type=Runes&upTo=7&lowVolume=shown`;
      await page.goto(cardsAddress);
      await expect(cards.heading).toBeVisible();
      await ranking.untilInteractive();
      await expect(page).toHaveTitle("Cards · PoE 1 · Trading Exile");
      await expect(
        page,
        "the Cards address still holds the settings the switch has to leave behind",
      ).toHaveURL((url) => `${url.pathname}${url.search}` === cardsAddress);

      const poe2Page = await holdPageRequest(page, "/poe2");

      await navbar.realm("PoE 2").click();

      await poe2Page.untilAsked();
      await navbar.expectRealmSelected("PoE 2");
      await expect(
        navbar.underNavbar,
        "the Cards page is announced as busy while PoE 2's page is on its way",
      ).toHaveAttribute("aria-busy", "true");
      await expect(
        navbar.underNavbar,
        "the Cards page is dimmed while PoE 2's page is on its way",
      ).not.toHaveCSS("opacity", "1");
      await expect(
        cards.heading,
        "the Cards page stays on screen while PoE 2's page is on its way",
      ).toBeVisible();

      poe2Page.release();

      await expect(page).toHaveURL((url) => url.pathname === "/poe2");
      await expect(
        ranking.heading,
        "PoE 2's Exchange page opens, not a missing page",
      ).toBeVisible();
      await expect(
        navbar.underNavbar,
        "the page is no longer announced as busy once PoE 2's has arrived",
      ).toHaveAttribute("aria-busy", "false");
      await expect(
        navbar.underNavbar,
        "the page is no longer dimmed once PoE 2's has arrived",
      ).toHaveCSS("opacity", "1");
      await navbar.expectRealmSelected("PoE 2");
      await navbar.expectCurrentPage("Exchange");
      await expect(
        navbar.pageLink("Cards"),
        "PoE 2 has no Cards page, so its navbar offers none",
      ).toHaveCount(0);
      await expect(page, "the Realm switch retitles the document").toHaveTitle(
        "Exchange · PoE 2 · Trading Exile",
      );

      // PoE 2's defaults in Chaos: its first type, the current League ranked over the previous one, up to League day 3, low
      // volume hidden.
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await ranking.expectSelection({
        base: "Chaos",
        upToDay: 3,
        lowVolumeShown: false,
        rankBy: poe2Current.name,
        leagues: [poe2Current.name, poe2Previous.name],
        itemsMatching: "item-",
        risers: [{ item: "item-0", change: "+100%" }],
        fallers: [{ item: "item-1", change: "-50%" }],
      });
      await expect(
        page.getByRole("complementary"),
        "no overview open on the page the switch opened",
      ).toHaveCount(0);
      await expect(
        ranking.selectedRows,
        "no row selected on the page the switch opened",
      ).toHaveCount(0);
      const opened = new URL(page.url());
      expect(
        { path: opened.pathname, query: [...opened.searchParams] },
        "the switch's address is PoE 2's Exchange page with the Base currency and nothing else of the Cards address",
      ).toEqual({ path: "/poe2", query: [["base", "chaos"]] });
    },
  );
});
