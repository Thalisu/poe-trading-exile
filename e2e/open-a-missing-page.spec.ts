import { dayZeros } from "./data/day-zero";
import { known, leagueWithItems, oneRiserOneFaller } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { CardsPage } from "./pages/cards.page";
import { Navbar } from "./pages/navbar.page";
import { NotFoundPage } from "./pages/not-found.page";
import { RankingPage } from "./pages/ranking.page";

test("PoE 2's Cards address says PoE 2 has no divination cards, under the navbar with PoE 2 selected and no page marked, and its link opens PoE 2's Exchange page, in the Base currency the address holds", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const navbar = new Navbar(ranking);
  const notFound = new NotFoundPage(page);
  const cards = new CardsPage(page);

  // Chaos is not the default Base currency, so a link that dropped the trader's choice would show.
  for (const { address, base } of [
    { address: "/poe2/cards", base: undefined },
    { address: "/poe2/cards?base=chaos", base: "chaos" },
  ]) {
    await test.step(address, async () => {
      await page.goto(address);

      await expect(
        notFound.reason,
        `${address} says why it opens no page`,
      ).toHaveText("PoE 2 has no divination cards.");
      await expect(
        cards.heading,
        `${address} does not show the Cards page`,
      ).toHaveCount(0);
      await ranking.layout.expectUnderNavbar(
        notFound.reason,
        "the reason the address opens no page",
      );
      await navbar.expectRealmSelected("PoE 2");
      // The navbar takes the page from the address again in the browser, so a mark it added there would only land once hydrated.
      await ranking.untilInteractive();
      await navbar.expectNoCurrentPage();

      await notFound.exchangeLink("PoE 2").click();

      await expect(
        ranking.heading,
        `the link on ${address} opens an Exchange page`,
      ).toBeVisible();
      await expect(
        page,
        `the link on ${address} opens PoE 2's Exchange page${base === undefined ? "" : " with the Base currency kept"}`,
      ).toHaveURL(
        (url) =>
          url.pathname === "/poe2" &&
          (base === undefined || url.searchParams.get("base") === base),
      );
      await navbar.expectRealmSelected("PoE 2");
      await navbar.expectCurrentPage("Exchange");
    });
  }
});

test("any other unknown address, under an unknown Realm or under either known one, says the page is not found, with no divination-card reason and no ranking", async ({
  page,
  seedLeague,
}) => {
  const [currentDay] = dayZeros(1);
  // A League with rows in each Realm, so a fallback to either Realm's data would put a ranking on screen.
  const withRows = {
    standing: "current",
    listed: 2,
    synced: 2,
    start: known(currentDay),
    histories: oneRiserOneFaller,
  } as const;
  await seedLeague(leagueWithItems({ ...withRows, realm: "poe1" }));
  // Seeded once PoE 1 is held, so every flow takes the PoE 1 lock before the PoE 2 one and none waits on the other.
  await seedLeague(
    leagueWithItems({ ...withRows, realm: "poe2", itemPrefix: "poe2-item" }),
  );
  const notFound = new NotFoundPage(page);
  const ranking = new RankingPage(page);

  for (const address of [
    "/poe3",
    "/poe3/cards",
    "/poe1/unknown",
    "/poe2/unknown",
  ]) {
    await page.goto(address);

    await expect(
      notFound.reason,
      `${address} says the page is not found`,
    ).toHaveText("Page not found.");
    await expect(
      page.getByText("PoE 2 has no divination cards."),
      `${address} does not give the divination-card reason`,
    ).toHaveCount(0);
    await expect(
      ranking.controls,
      `${address} shows no ranking controls`,
    ).toHaveCount(0);
    for (const title of ["Risers", "Fallers"] as const) {
      await expect(
        ranking.table(title),
        `${address} shows no ${title} table`,
      ).toHaveCount(0);
    }
  }
});
