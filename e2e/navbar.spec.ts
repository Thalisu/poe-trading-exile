import { expect, test } from "./fixtures/league-store";
import { Navbar } from "./pages/navbar.page";
import { RankingPage } from "./pages/ranking.page";

const everyPage = [
  {
    address: "/poe1",
    realm: "PoE 1",
    realmPages: ["Exchange", "Stash", "Cards"],
    exchangeAddress: "/poe1",
    currentPage: "Exchange",
  },
  {
    address: "/poe2",
    realm: "PoE 2",
    realmPages: ["Exchange", "Stash"],
    exchangeAddress: "/poe2",
    currentPage: "Exchange",
  },
  {
    address: "/poe1/cards",
    realm: "PoE 1",
    realmPages: ["Exchange", "Stash", "Cards"],
    exchangeAddress: "/poe1",
    currentPage: "Cards",
  },
] as const;

test("every page shows the navbar: the wordmark opening the Realm's Exchange page on the left, the Realm's pages in the centre and the Realm switch on the right with the current Realm selected", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);

  for (const { address, realm, realmPages, exchangeAddress } of everyPage) {
    await test.step(`the navbar on ${address}`, async () => {
      await page.goto(address);

      await expect(
        navbar.pageLinks,
        `the navbar on ${address} lists ${realm}'s pages`,
      ).toHaveText(realmPages);
      await navbar.expectRealmSelected(realm);
      await navbar.expectLeftToRight();

      await navbar.wordmark.click();
      // The wordmark's address carries the Base currency and `address` has no query, so `base` proves the press navigated
      // even from the Exchange page itself.
      await expect(
        page,
        `the wordmark on ${address} opens ${exchangeAddress}`,
      ).toHaveURL(
        (url) =>
          url.pathname === exchangeAddress && url.searchParams.has("base"),
      );
      await expect(
        ranking.heading,
        `the wordmark on ${address} opens the Exchange page`,
      ).toBeVisible();
      await navbar.expectRealmSelected(realm);
    });
  }
});

test("the page being read is the one navbar link underlined and announced as the current page", async ({
  page,
}) => {
  const navbar = new Navbar(page);

  for (const { address, currentPage } of everyPage) {
    await test.step(`the current page on ${address}`, async () => {
      await page.goto(address);

      await navbar.expectCurrentPage(currentPage);
    });
  }
});
