import { dayZeros } from "./data/day-zero";
import { known, leagueWithItems, oneRiserOneFaller } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { CardsPage } from "./pages/cards.page";
import { Navbar } from "./pages/navbar.page";
import { holdPageRequest } from "./pages/page-requests";
import { RankingPage } from "./pages/ranking.page";

test("pressing Cards twice, or Exchange while Cards is on its way, ends on the last page pressed with the navbar marking it", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  await seedLeague(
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
  const cards = new CardsPage(page);

  await test.step("Cards pressed twice", async () => {
    await ranking.goto();
    const cardsPage = await holdPageRequest(page, "/poe1/cards");

    await navbar.pageLink("Cards").click();
    await cardsPage.untilAsked();
    await navbar.pageLink("Cards").click();
    cardsPage.release();
    await cardsPage.untilAnswered();

    await expect(
      cards.heading,
      "pressing Cards twice opens the Cards page",
    ).toBeVisible();
    // A page link under the pointer shows an underline of its own, so the pointer leaves the one just pressed.
    await page.mouse.move(0, 0);
    await navbar.expectCurrentPage("Cards");

    await page.goBack();
    await expect(
      page,
      "one Back leaves the Cards page pressed twice",
    ).toHaveURL("/poe1");
    await expect(ranking.heading).toBeVisible();
    await navbar.expectCurrentPage("Exchange");
  });

  await test.step("Exchange pressed while Cards is on its way", async () => {
    // A document load empties the router's cache, so Cards is asked for again.
    await ranking.goto();
    const cardsPage = await holdPageRequest(page, "/poe1/cards");

    await navbar.pageLink("Cards").click();
    await cardsPage.untilAsked();
    await navbar.pageLink("Exchange").click();

    // Exchange was already on screen; only the pressed link's address carries the Base currency.
    await expect(page, "the Exchange press lands").toHaveURL(
      "/poe1?base=divine",
    );
    await expect(
      ranking.heading,
      "the Exchange page shows while Cards is still on its way",
    ).toBeVisible();
    await page.mouse.move(0, 0);
    await navbar.expectCurrentPage("Exchange");

    cardsPage.release();
    await cardsPage.untilAnswered();

    // A change made after the late answer, and the Back out of it: had Cards landed in between, Back would return to it.
    await ranking.toggleLowVolume();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === "/poe1" &&
        url.searchParams.get("lowVolume") === "shown",
    );
    await page.goBack();
    await expect(
      page,
      "the late Cards answer never took the Exchange page's place",
    ).toHaveURL("/poe1?base=divine");
    await expect(
      ranking.heading,
      "the Exchange page still shows after Cards has been answered",
    ).toBeVisible();
    await expect(cards.heading).toBeHidden();
    await navbar.expectCurrentPage("Exchange");
  });
});
