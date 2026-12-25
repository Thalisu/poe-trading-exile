import { realmPagePath } from "@/lib/site/realm-pages";
import { realmLeagueNames } from "./backend/leagues";
import { expect, test } from "./fixtures/league-store";
import { CardsPage } from "./pages/cards.page";
import { recordDataRequests } from "./pages/data-requests";
import { Navbar } from "./pages/navbar.page";
import { NotFoundPage } from "./pages/not-found.page";
import { RankingPage } from "./pages/ranking.page";
import { dayZeros } from "./data/day-zero";
import {
  chaosAtAHundredthOver,
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { holdPageRequest } from "./pages/page-requests";

/** The Exchange page polls the sync status every 10 s; the watch outlasts one period with margin for a late timer. */
const pollPeriodWithMargin = 10_000 + 3_000;

test("PoE 1's Cards address opens the Cards page, not the not-found page and not the Exchange ranking", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const cards = new CardsPage(page);
  const notFound = new NotFoundPage(page);
  const cardsAddress = realmPagePath({ realm: "poe1", page: "cards" });

  await page.goto(cardsAddress);

  await expect(
    cards.heading,
    `${cardsAddress} shows the Cards page`,
  ).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === cardsAddress);
  for (const reason of ["Page not found.", "PoE 2 has no divination cards."]) {
    await expect(
      notFound.reason.filter({ hasText: reason }),
      `${cardsAddress} does not show the not-found page saying "${reason}"`,
    ).toHaveCount(0);
  }
  await expect(
    ranking.controls,
    `${cardsAddress} shows no ranking controls`,
  ).toHaveCount(0);
  for (const title of ["Risers", "Fallers"] as const) {
    await expect(
      ranking.table(title),
      `${cardsAddress} shows no ${title} table`,
    ).toHaveCount(0);
  }
});

test("with no League stored for PoE 1, PoE 1's Cards address still opens the Cards page, with no note that no League is synced", async ({
  page,
  withEmptyRealm,
}) => {
  const ranking = new RankingPage(page);
  const cards = new CardsPage(page);
  const cardsAddress = realmPagePath({ realm: "poe1", page: "cards" });

  // The ranking flows seed poe1 too, so it is emptied only once their seeds are gone, and stays closed to new seeds while the page renders.
  await withEmptyRealm("poe1", async () => {
    // Other worktrees' runs share the local database; a League written into the Realm meanwhile stops the flow here, not on the screen.
    expect(
      await realmLeagueNames("poe1"),
      "the Realm still held Leagues after it was emptied",
    ).toEqual([]);

    await page.goto(cardsAddress);

    await expect(
      cards.heading,
      `${cardsAddress} shows the Cards page with no League stored`,
    ).toBeVisible();
    await expect(page).toHaveURL((url) => url.pathname === cardsAddress);
    await expect(
      ranking.noLeagueSynced,
      `${cardsAddress} shows no note that no League is synced`,
    ).toHaveCount(0);
  });
});

test("while PoE 1's Cards page is open, the browser asks for no prices and no sync status, through a full sync-status poll period", async ({
  page,
}) => {
  test.setTimeout(30_000 + pollPeriodWithMargin);
  const ranking = new RankingPage(page);
  const cards = new CardsPage(page);
  const cardsAddress = realmPagePath({ realm: "poe1", page: "cards" });
  const dataRequests = recordDataRequests(page);

  await page.goto(cardsAddress);
  await expect(
    cards.heading,
    `${cardsAddress} shows the Cards page, so the quiet below is the Cards page's`,
  ).toBeVisible();
  await ranking.untilInteractive();
  // The window is the observation itself: a poll the page started would only be sent once a period has passed.
  await page.waitForTimeout(pollPeriodWithMargin);

  // No screen shows a request the page should never send, so the browser's own requests are the outcome.
  expect(
    dataRequests,
    `${cardsAddress} sends no data request while it stays open`,
  ).toEqual([]);
});

test("PoE 1's Cards page opened in Chaos keeps base=chaos in its address once it has loaded", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const cards = new CardsPage(page);
  const cardsInChaos = `${realmPagePath({ realm: "poe1", page: "cards" })}?base=chaos`;

  await page.goto(cardsInChaos);
  await expect(
    cards.heading,
    `${cardsInChaos} shows the Cards page`,
  ).toBeVisible();
  // A client-side rewrite of the address would only land once the router has hydrated.
  await ranking.untilInteractive();

  // The navbar links and the Realm switch read the Base currency from the address, so the address is the outcome.
  await expect(
    page,
    `${cardsInChaos} keeps its address, Base currency included, once loaded`,
  ).toHaveURL((url) => `${url.pathname}${url.search}` === cardsInChaos);
});

test("pressing Cards on PoE 1's Exchange page in Chaos opens the Cards page under the navbar, saying it is a work in progress, with Cards the one page marked and the address still in Chaos", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);
  const cards = new CardsPage(page);
  const exchangeInChaos = `${realmPagePath({ realm: "poe1", page: "exchange" })}?base=chaos`;
  const cardsInChaos = `${realmPagePath({ realm: "poe1", page: "cards" })}?base=chaos`;

  // Chaos is not the default Base currency, so an address that dropped the trader's choice would show.
  await page.goto(exchangeInChaos);
  await ranking.untilInteractive();
  await expect(
    navbar.pageLinks,
    "the navbar on PoE 1's Exchange page lists PoE 1's pages",
  ).toHaveText(["Exchange", "Stash", "Cards"]);

  await navbar.pageLink("Cards").click();

  await expect(
    cards.heading,
    "pressing Cards opens the Cards page",
  ).toBeVisible();
  await ranking.layout.expectUnderNavbar(cards.heading, "the Cards page");
  await expect(
    cards.workInProgress,
    "the Cards page says it is a work in progress, so it does not read as broken",
  ).toBeVisible();
  await ranking.layout.expectUnderNavbar(
    cards.workInProgress,
    "the line saying the Cards page is a work in progress",
  );
  await expect(
    page,
    "the Cards page opens with the Base currency kept",
  ).toHaveURL(cardsInChaos);
  // A page link under the pointer shows an underline of its own, so the pointer leaves the one just pressed.
  await page.mouse.move(0, 0);
  await navbar.expectCurrentPage("Cards");
});

test("PoE 1's Cards page has no table, no control and no price, only its title and the line saying it is a work in progress", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const cards = new CardsPage(page);
  const cardsAddress = realmPagePath({ realm: "poe1", page: "cards" });

  await page.goto(cardsAddress);
  await expect(
    cards.workInProgress,
    `${cardsAddress} shows the Cards page's line, so the absences below are read off the rendered page`,
  ).toBeVisible();
  // Anything the page only draws in the browser would land once the router has hydrated.
  await ranking.untilInteractive();

  await expect(cards.tables, `${cardsAddress} shows no table`).toHaveCount(0);
  await expect(
    cards.controls,
    `${cardsAddress} shows no control under the navbar`,
  ).toHaveCount(0);
  // A price can be written in any form, so the page's whole text is compared rather than searched for one.
  const titleAndLine = [
    await cards.heading.innerText(),
    await cards.workInProgress.innerText(),
  ].join(" ");
  await expect(
    cards.body,
    `${cardsAddress} shows no price, nor any other text beside its title and its line`,
  ).toHaveText(titleAndLine, {
    useInnerText: true,
  });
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
      secondaryHistory: chaosAtAHundredthOver(8),
    }),
    leagueWithItems({
      realm: "poe2",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(previousDay),
      histories: oneRiserOneFaller,
      secondaryHistory: chaosAtAHundredthOver(4),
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
      await navbar.expectBusyUnderNavbar(
        true,
        "the Cards page is announced as busy while PoE 2's page is on its way",
      );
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
      await navbar.expectBusyUnderNavbar(
        false,
        "the page is no longer announced as busy once PoE 2's has arrived",
      );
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
