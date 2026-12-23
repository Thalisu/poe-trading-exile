import { navbarLinks, realmPagePath } from "@/lib/site/realm-pages";
import { withLeagueReadsHeld } from "./backend/leagues";
import { dayZeros } from "./data/day-zero";
import {
  chaosAtAHundredthOver,
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { CardsPage } from "./pages/cards.page";
import { Navbar } from "./pages/navbar.page";
import { holdPageRequest } from "./pages/page-requests";
import { type ExpectedSelection, RankingPage } from "./pages/ranking.page";

test("pressing Cards and then Exchange from the Exchange page left at a full selection in Chaos opens each marked and in Chaos, the Exchange page at its defaults, and going back returns the selection it had; pressing Exchange there reopens it at its defaults in Chaos, one Back away from that selection", async ({
  page,
  withSoleLeagues,
}) => {
  const [leagueADay, leagueBDay] = dayZeros(2);
  // Eight League days, so "Up to day" reaches 7. Each item holds still to day 2 and moves on day 3 and day 7, so its Change
  // up to day 3 differs from its Change up to day 7. A ranks item-0 over item-1, B the other way round; item-3 trades under
  // the volume floor. Chaos stays at a hundredth of a Divine, so the Chaos Base currency ranks them.
  const item0 = daily([1, 1, 1, 2, 2, 2, 2, 3]);
  const item1 = daily([1, 1, 1, 1.5, 1.5, 1.5, 1.5, 2.5]);
  const item2 = daily([1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.25]);
  const item3 = daily([1, 1, 1, 1.1, 1.1, 1.1, 1.1, 1.2], 5);
  const chaosAtAHundredth = chaosAtAHundredthOver(8);
  const ranking = new RankingPage(page);
  const navbar = new Navbar(ranking);
  const cards = new CardsPage(page);

  // Held alone, since the defaults read every PoE 1 League and another flow's could take them over. Both are current, so the
  // default is A alone, the one with the latest Day 0, ranked by itself.
  await withSoleLeagues(
    [
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 4,
        synced: 4,
        start: known(leagueADay),
        histories: [item0, item1, item2, item3],
        secondaryHistory: chaosAtAHundredth,
      }),
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 4,
        synced: 4,
        start: known(leagueBDay),
        histories: [item1, item0, item2, item3],
        secondaryHistory: chaosAtAHundredth,
      }),
    ],
    "move-between-pages",
    async ([leagueA, leagueB]) => {
      await ranking.goto({
        leagues: [leagueA.name, leagueB.name],
        rankBy: leagueA.name,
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
      await ranking.rankByTab(leagueB.name).click();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("rankBy") === leagueB.name,
      );

      await ranking.itemRow("Risers", "item-1").click();
      await expect(page).toHaveURL((url) => url.searchParams.has("item"));
      await ranking.expectOverviewOn("Risers", "item-1", "the click");
      await expect(page).toHaveTitle("Exchange · PoE 1 · Trading Exile");

      await navbar.pageLink("Cards").click();
      await expect(
        cards.heading,
        "pressing Cards opens the Cards page",
      ).toBeVisible();
      await navbar.expectCurrentPage("Cards");
      await expect(page, "pressing Cards retitles the document").toHaveTitle(
        "Cards · PoE 1 · Trading Exile",
      );
      // The Cards page shows no price yet, so its address is the one place that tells which selection reached it.
      await expect(
        page,
        "the Cards page opens with the Base currency and nothing else of the selection",
      ).toHaveURL("/poe1/cards?base=chaos");

      await navbar.pageLink("Exchange").click();
      await expect(
        ranking.heading,
        "pressing Exchange opens the Exchange page",
      ).toBeVisible();
      await navbar.expectCurrentPage("Exchange");
      await expect(page, "pressing Exchange retitles the document").toHaveTitle(
        "Exchange · PoE 1 · Trading Exile",
      );

      // PoE 1's defaults over the two Leagues, in Chaos: A alone ranked by itself, up to League day 3, low volume hidden.
      const defaultsInChaos: ExpectedSelection = {
        base: "Chaos",
        upToDay: 3,
        lowVolumeShown: false,
        rankBy: leagueA.name,
        leagues: [leagueA.name],
        itemsMatching: "item-",
        risers: [
          { item: "item-0", change: "+100%" },
          { item: "item-1", change: "+50%" },
        ],
        fallers: [{ item: "item-2", change: "-50%" }],
      };
      await ranking.expectSelection(defaultsInChaos);
      await expect(
        page.getByRole("complementary"),
        "no overview open on the Exchange page the press opened",
      ).toHaveCount(0);
      await expect(
        ranking.selectedRows,
        "no row selected on the Exchange page the press opened",
      ).toHaveCount(0);
      await expect(
        page,
        "the Exchange page opens with the Base currency and nothing else of the selection",
      ).toHaveURL("/poe1?base=chaos");

      await page.goBack();
      await expect(cards.heading).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("rankBy") === leagueB.name,
      );
      await ranking.expectOverviewOn("Risers", "item-1", "going back");
      // An open overview takes the place of the tables' sparkline column, which expectSelection reads the Window from.
      await ranking.overviewPanel.overviewCloseButton("item-1").click();
      // The selection built above: both Leagues ranked by B in Chaos up to League day 7, low volume shown.
      const fullSelection: ExpectedSelection = {
        base: "Chaos",
        upToDay: 7,
        lowVolumeShown: true,
        rankBy: leagueB.name,
        leagues: [leagueA.name, leagueB.name],
        itemsMatching: "item-",
        risers: [
          { item: "item-1", change: "+200%" },
          { item: "item-0", change: "+150%" },
          { item: "item-3", change: "+20%", lowVolume: true },
        ],
        fallers: [{ item: "item-2", change: "-75%" }],
      };
      await ranking.expectSelection(fullSelection);

      await test.step("Exchange pressed on the Exchange page", async () => {
        await ranking.itemRow("Risers", "item-1").click();
        await expect(page).toHaveURL((url) => url.searchParams.has("item"));
        await ranking.expectOverviewOn("Risers", "item-1", "the second click");
        const fullSelectionAddress = page.url();

        await navbar.pageLink("Exchange").click();
        await expect(
          page,
          "pressing the current page keeps the Base currency and nothing else of the selection",
        ).toHaveURL("/poe1?base=chaos");
        await navbar.expectCurrentPage("Exchange");
        await ranking.expectSelection(defaultsInChaos);
        await expect(
          page.getByRole("complementary"),
          "no overview open once the current page is pressed",
        ).toHaveCount(0);
        await expect(
          ranking.selectedRows,
          "no row selected once the current page is pressed",
        ).toHaveCount(0);

        await page.goBack();
        await expect(
          page,
          "one Back leaves the defaults the press opened",
        ).toHaveURL(fullSelectionAddress);
        await ranking.expectOverviewOn(
          "Risers",
          "item-1",
          "going back from the press on the current page",
        );
        await ranking.overviewPanel.overviewCloseButton("item-1").click();
        await ranking.expectSelection(fullSelection);
      });
    },
  );
});

test('pressing "PoE 2" on PoE 1\'s Cards page in Chaos, its address still holding a type, an "Up to day" and low volume shown, selects it at once and shows the page as busy, then opens PoE 2\'s Exchange page, marked and with no Cards in the navbar, at its defaults in Chaos', async ({
  page,
  withSoleLeagues,
}) => {
  const [currentDay, previousDay] = dayZeros(2);
  const ranking = new RankingPage(page);
  const navbar = new Navbar(ranking);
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
      secondaryHistory: daily([0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01]),
    }),
    leagueWithItems({
      realm: "poe2",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(previousDay),
      histories: oneRiserOneFaller,
      secondaryHistory: daily([0.01, 0.01, 0.01, 0.01]),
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

      await ranking.segment("Realm", "PoE 2").click();

      await poe2Page.untilAsked();
      await navbar.expectRealmSelected("PoE 2");
      await expect(
        ranking.underNavbar,
        "the Cards page is announced as busy while PoE 2's page is on its way",
      ).toHaveAttribute("aria-busy", "true");
      await expect(
        ranking.underNavbar,
        "the Cards page is dimmed while PoE 2's page is on its way",
      ).not.toHaveCSS("opacity", "1");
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
      await expect(
        ranking.underNavbar,
        "the page is no longer announced as busy once PoE 2's has arrived",
      ).toHaveAttribute("aria-busy", "false");
      await expect(
        ranking.underNavbar,
        "the page is no longer dimmed once PoE 2's has arrived",
      ).toHaveCSS("opacity", "1");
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
  const navbar = new Navbar(ranking);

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
  const navbar = new Navbar(new RankingPage(page));

  for (const { address, currentPage } of everyPage) {
    await test.step(`the current page on ${address}`, async () => {
      await page.goto(address);

      await navbar.expectCurrentPage(currentPage);
    });
  }
});

test("pressing Exchange on the Cards page shows the Exchange page's skeleton while its ranking is on its way, with the navbar in place and working, then the ranking", async ({
  page,
  withSoleLeagues,
}) => {
  const [dayZero] = dayZeros(1);
  const ranking = new RankingPage(page);
  const navbar = new Navbar(ranking);
  const cards = new CardsPage(page);

  // Held alone, since the navbar link names no League and another flow's could take over the default selection.
  await withSoleLeagues(
    [
      leagueWithItems({
        realm: "poe1",
        standing: "current",
        listed: 2,
        synced: 2,
        start: known(dayZero),
        histories: oneRiserOneFaller,
      }),
    ],
    "skeleton",
    async () => {
      await page.goto("/poe1/cards");
      await ranking.untilInteractive();
      await expect(cards.heading).toBeVisible();
      const beforeThePress = await navbar.placement();

      await withLeagueReadsHeld(async () => {
        await navbar.pageLink("Exchange").click();

        await expect(
          ranking.skeleton,
          "the Exchange page's skeleton shows while its ranking is on its way",
        ).toBeVisible();
        await expect(
          cards.heading,
          "the Cards page has given way to the skeleton",
        ).toBeHidden();
        expect(
          await navbar.placement(),
          "the navbar has not moved while the skeleton shows",
        ).toEqual(beforeThePress);
        await ranking.layout.expectUnderNavbar(
          ranking.skeleton,
          "the skeleton",
        );
        await navbar.expectCurrentPage("Exchange");

        await navbar.pageLink("Cards").click();
        await expect(
          cards.heading,
          "the navbar leads back to the Cards page while the ranking is still on its way",
        ).toBeVisible();

        await navbar.pageLink("Exchange").click();
        await expect(
          ranking.skeleton,
          "the skeleton shows again on the way back to the Exchange page",
        ).toBeVisible();
      });

      await expect(
        ranking.itemRow("Risers", "item-0"),
        "the ranking shows once it has been read",
      ).toBeVisible();
      await expect(
        ranking.skeleton,
        "the ranking has replaced the skeleton",
      ).toHaveCount(0);
      expect(
        await navbar.placement(),
        "the navbar has not moved once the ranking shows",
      ).toEqual(beforeThePress);

      await navbar.pageLink("Stash").click();
      await expect(page, "pressing Stash retitles the document").toHaveTitle(
        "Stash · PoE 1 · Trading Exile",
      );
      await ranking.segment("Realm", "PoE 2").click();
      await expect(
        page,
        "the Realm switch on the Stash page retitles the document",
      ).toHaveTitle("Stash · PoE 2 · Trading Exile");
    },
  );
});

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
  const navbar = new Navbar(ranking);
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
