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
import { RankingPage } from "./pages/ranking.page";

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
  await navbar.expectBusyUnderNavbar(
    true,
    "the page is announced as busy while PoE 2's is on its way",
  );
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
  await navbar.expectBusyUnderNavbar(
    false,
    "the page is no longer announced as busy once PoE 2's has arrived",
  );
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
