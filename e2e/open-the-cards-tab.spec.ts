import { realmPagePath } from "@/lib/site/realm-pages";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test("PoE 1's Cards address opens the Cards page, not the not-found page and not the Exchange ranking", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const cardsAddress = realmPagePath({ realm: "poe1", page: "cards" });

  await page.goto(cardsAddress);

  await expect(
    page
      .getByRole("main")
      .getByRole("heading", { level: 1, name: "Cards", exact: true }),
    `${cardsAddress} shows the Cards page`,
  ).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === cardsAddress);
  await expect(
    page.getByRole("heading", {
      name: "This page could not be found.",
      exact: true,
    }),
    `${cardsAddress} does not show the not-found page`,
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "404", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Trading Exile", exact: true }),
    `${cardsAddress} does not show the Exchange page's masthead`,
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
