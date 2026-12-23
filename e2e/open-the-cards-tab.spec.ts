import { realmPagePath } from "@/lib/site/realm-pages";
import { realmLeagueNames } from "./backend/leagues";
import { expect, test } from "./fixtures/league-store";
import { CardsPage } from "./pages/cards.page";
import { recordDataRequests } from "./pages/data-requests";
import { Navbar } from "./pages/navbar.page";
import { NotFoundPage } from "./pages/not-found.page";
import { RankingPage } from "./pages/ranking.page";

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
    page.getByRole("heading", { name: "Trading Exile", exact: true }),
    `${cardsAddress} does not show a heading of the retired masthead`,
  ).toHaveCount(0);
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
  const navbar = new Navbar(ranking);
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
  await expect(
    cards.body,
    `${cardsAddress} shows no price, nor any other text beside its title and its line`,
  ).toHaveText("Cards This page is a work in progress.", {
    useInnerText: true,
  });
});
