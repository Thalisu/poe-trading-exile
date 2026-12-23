import { expect, test } from "@playwright/test";
import { CardsPage } from "./pages/cards.page";
import { NotFoundPage } from "./pages/not-found.page";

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
