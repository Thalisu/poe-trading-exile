import { dayZeros } from "./data/day-zero";
import { known, leagueWithItems, oneRiserOneFaller } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { CardsPage } from "./pages/cards.page";
import { NotFoundPage } from "./pages/not-found.page";
import { RankingPage } from "./pages/ranking.page";

test("PoE 2's Cards address says PoE 2 has no divination cards, and does not open the Cards page", async ({
  page,
}) => {
  const notFound = new NotFoundPage(page);
  const cards = new CardsPage(page);
  const missingCardsAddress = "/poe2/cards";

  await page.goto(missingCardsAddress);

  await expect(
    notFound.reason,
    `${missingCardsAddress} says why it opens no page`,
  ).toHaveText("PoE 2 has no divination cards.");
  await expect(
    cards.heading,
    `${missingCardsAddress} does not show the Cards page`,
  ).toHaveCount(0);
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
