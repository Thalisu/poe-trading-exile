import { dayZeros } from "./data/day-zero";
import {
  chaosAtAHundredthOver,
  daily,
  fourItemsInThreeLeagues,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { Navbar } from "./pages/navbar.page";
import { holdPageRequest } from "./pages/page-requests";
import { RankingPage } from "./pages/ranking.page";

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

  await withSoleLeagues(
    poe2,
    "PoE 2 default",
    async ([poe2Current, poe2Previous]) => {
      await ranking.goto();

      await ranking.segment("Realm", "PoE 2").click();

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

  await withSoleLeagues(
    poe2,
    "PoE 2 default",
    async ([poe2Current, poe2Previous]) => {
      await ranking.goto({
        leagues: [poe1League.name],
        rankBy: poe1League.name,
      });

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
      await ranking.typeSelect.selectOption({ label: "Divination Card" });
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("type") === "DivinationCard",
      );
      await ranking.itemRow("Risers", "item-0").click();
      await ranking.expectOverviewOn("Risers", "item-0", "opening item-0");

      await ranking.segment("Realm", "PoE 2").click();

      await expect(page).toHaveURL((url) => url.pathname === "/poe2");
      ranking.expectAddressOnExchangePage("poe2", "switching the Realm");
      await expect(ranking.segment("Realm", "PoE 2")).toBeChecked();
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
  const navbar = new Navbar(ranking);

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

      await ranking.segment("Realm", "PoE 2").click();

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

      await ranking.segment("Realm", "PoE 1").click();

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
  const navbar = new Navbar(ranking);
  await ranking.goto({ leagues: [league.name], rankBy: league.name });
  const poe2Page = await holdPageRequest(page, "/poe2");

  await ranking.segment("Realm", "PoE 2").click();

  await poe2Page.untilAsked();
  await navbar.expectRealmSelected("PoE 2");
  await expect(
    ranking.underNavbar,
    "the page is announced as busy while PoE 2's is on its way",
  ).toHaveAttribute("aria-busy", "true");
  await expect(
    ranking.underNavbar,
    "the page is dimmed while PoE 2's is on its way",
  ).not.toHaveCSS("opacity", "1");
  await expect(
    ranking.controls,
    "PoE 1's ranking controls stay on screen while PoE 2's page is on its way",
  ).toBeVisible();
  ranking.expectAddressOnExchangePage(
    "poe1",
    "pressing PoE 2 with its page still on its way",
  );

  poe2Page.release();

  await expect(page).toHaveURL((url) => url.pathname === "/poe2");
  await expect(
    ranking.underNavbar,
    "the page is no longer announced as busy once PoE 2's has arrived",
  ).toHaveAttribute("aria-busy", "false");
  await expect(
    ranking.underNavbar,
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
  await ranking.goto({ leagues: [league.name], rankBy: league.name });
  const chaosRanking = await holdPageRequest(page, "/poe1");

  await ranking.segment("Base currency", "Chaos").click();
  await chaosRanking.untilAsked();
  await ranking.segment("Realm", "PoE 2").click();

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

  await withSoleLeagues(poe2, "PoE 2 default", async () => {
    await ranking.goto({
      leagues: [poe1League.name],
      rankBy: poe1League.name,
    });
    // Never released: PoE 1's page up to day 7 cannot arrive before the press, however fast the server is.
    await holdPageRequest(page, "/poe1");

    await ranking.upToDay.fill("7");
    await ranking.segment("Realm", "PoE 2").click();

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

test("picking Chaos as Base currency recomputes every Change and sparkline in chaos and re-sorts the Risers and the Fallers", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(dayZero),
      // Rates in divine. Divine doubles against chaos over the Window, so every item gains twice as much in chaos,
      // except item-1, first traded on day 2, which only catches divine's rise from 160 to 200 chaos.
      histories: [
        daily([1, 1.1, 1.2, 1.5]),
        [
          { day: 2, rate: 1, volume: 100 },
          { day: 3, rate: 1.6, volume: 100 },
        ],
        daily([1, 0.9, 0.8, 0.75]),
        daily([1, 0.8, 0.6, 0.4]),
      ],
      secondaryHistory: daily(
        [100, 125, 160, 200].map((divineInChaos) => 1 / divineInChaos),
      ),
    }),
  );
  const ranking = new RankingPage(page);
  // The seeded items only: the chaos item itself ranks among them too.
  const risers = ranking.rowHeaders("Risers").filter({ hasText: "item-" });
  const fallers = ranking.rowHeaders("Fallers").filter({ hasText: "item-" });

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await expect(risers).toHaveText([/item-1/, /item-0/]);
  await expect(fallers).toHaveText([/item-3/, /item-2/]);

  await ranking.segment("Base currency", "Chaos").click();

  await expect(risers).toHaveText([/item-0/, /item-1/, /item-2/]);
  await expect(fallers).toHaveText([/item-3/]);
  await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
    "+200%",
  );
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+100%",
  );
  await expect(await ranking.cell("Risers", "item-2", "Change")).toHaveText(
    "+50%",
  );
  await expect(await ranking.cell("Fallers", "item-3", "Change")).toHaveText(
    "-20%",
  );
  // item-2 falls in divine yet rises in chaos, so its line now ends at its highest rate.
  await expect
    .poll(() => ranking.sparklineEnd("Risers", "item-2"))
    .toBeLessThan(0.5);
});

test("the PoE 1 Type select lists PoE 1's types, and picking Essence ranks every Essence item of the League and no Currency item", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 6,
      synced: 6,
      start: known(dayZero),
      // item-0 and item-1 are Currency, one rising and one falling; item-2 to item-5 are Essence, two rising and two falling.
      types: [
        "Currency",
        "Currency",
        "Essence",
        "Essence",
        "Essence",
        "Essence",
      ],
      histories: [
        ...oneRiserOneFaller,
        daily([1, 1.4, 1.8, 2]),
        daily([1, 1.1, 1.3, 1.5]),
        daily([1, 0.8, 0.6, 0.4]),
        daily([1, 0.95, 0.9, 0.8]),
      ],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  for (const type of ["Currency", "Fragment", "Essence", "Divination Card"]) {
    await expect(
      ranking.typeSelect.getByRole("option", { name: type, exact: true }),
    ).toBeAttached();
  }
  await expect(
    ranking.typeSelect.getByRole("option", { name: "Runes", exact: true }),
  ).toHaveCount(0);

  await ranking.typeSelect.selectOption({ label: "Essence" });

  // Full lists of rows, so neither table drops an Essence item nor keeps a Currency one.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-2/, /item-3/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-4/, /item-5/]);
});

test('setting "Up to day" to 7 recomputes every Change from Day 0 to League day 7 and re-ranks the Risers and the Fallers by it', async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 3,
      synced: 3,
      start: known(dayZero),
      // Eight League days, so the stepper reaches day 7. item-0 leads the Risers at day 3 yet falls by day 7;
      // item-1 trails it at day 3 and leads at day 7; item-2 falls hardest at day 3 and recovers part of it by day 7.
      histories: [
        daily([1, 1.5, 2, 3, 2.5, 2, 1.5, 0.5]),
        daily([1, 1.1, 1.2, 1.5, 2, 3, 3.5, 4]),
        daily([1, 0.8, 0.6, 0.4, 0.5, 0.6, 0.7, 0.8]),
      ],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/, /item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-2/]);

  await ranking.upToDay.fill("7");

  await expect(ranking.columnHeader("Risers", "Day 0–7")).toBeVisible();
  await expect(ranking.columnHeader("Fallers", "Day 0–7")).toBeVisible();
  // Full lists of rows, so item-0 has left the Risers for the Fallers rather than showing in both.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-0/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+300%",
  );
  await expect(await ranking.cell("Fallers", "item-0", "Change")).toHaveText(
    "-50%",
  );
  await expect(await ranking.cell("Fallers", "item-2", "Change")).toHaveText(
    "-20%",
  );
});

test('clicking another League\'s "Rank by" tab ranks the Risers and the Fallers by that League, and the chip columns show every other selected League', async ({
  page,
  seedLeague,
}) => {
  const [leagueADay, leagueBDay, leagueCDay] = dayZeros(3);
  const leagueA = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(leagueADay),
      histories: fourItemsInThreeLeagues.a,
    }),
  );
  const leagueB = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(leagueBDay),
      histories: fourItemsInThreeLeagues.b,
    }),
  );
  const leagueC = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(leagueCDay),
      histories: fourItemsInThreeLeagues.c,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [leagueA.name, leagueB.name, leagueC.name],
    rankBy: leagueA.name,
  });

  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/, /item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-2/, /item-3/]);

  await ranking.rankByTab(leagueB.name).click();

  await expect(ranking.activeRankByTab()).toHaveAccessibleName(leagueB.name);
  // Full lists of rows, in B's order rather than A's.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-1/, /item-0/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-3/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+200%",
  );
  await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
    "+25%",
  );
  await expect(await ranking.cell("Fallers", "item-3", "Change")).toHaveText(
    "-75%",
  );
  await expect(await ranking.cell("Fallers", "item-2", "Change")).toHaveText(
    "-10%",
  );
  for (const table of ["Risers", "Fallers"] as const) {
    await expect(ranking.columnHeader(table, leagueA.name)).toBeVisible();
    await expect(ranking.columnHeader(table, leagueC.name)).toBeVisible();
    await expect(ranking.columnHeader(table, leagueB.name)).toHaveCount(0);
  }
});
