import type { AddressParams } from "@/lib/ranking/address";
import { navbarLinks } from "@/lib/site/realm-pages";
import { dayZeros } from "./data/day-zero";
import { daily, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { type ExpectedSelection, RankingPage } from "./pages/ranking.page";

test("the Exchange link from the Exchange page left at a full selection in Chaos opens it at its defaults in Chaos, and going back returns the selection it had", async ({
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
  const chaosAtAHundredth = daily(Array.from({ length: 8 }, () => 0.01));
  const ranking = new RankingPage(page);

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

      const leftAt = new URL(page.url()).searchParams;
      const params: AddressParams = Object.fromEntries(
        [...new Set(leftAt.keys())].map((key) => [key, leftAt.getAll(key)]),
      );
      const exchangeLink = navbarLinks({ realm: "poe1", params }).find(
        ({ ref }) => ref.page === "exchange",
      );
      if (exchangeLink === undefined)
        throw new Error("expected an Exchange link in the PoE 1 navbar");

      await page.goto(exchangeLink.href);
      await ranking.untilInteractive();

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
        "no overview open on the page the link opened",
      ).toHaveCount(0);
      await expect(
        ranking.selectedRows,
        "no row selected on the page the link opened",
      ).toHaveCount(0);
      const opened = new URL(page.url());
      expect(
        { path: opened.pathname, query: [...opened.searchParams] },
        "the link's address carries the Base currency and nothing else of the selection",
      ).toEqual({ path: "/poe1", query: [["base", "chaos"]] });

      await page.goBack();
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("rankBy") === leagueB.name,
      );
      // The selection built above: both Leagues ranked by B in Chaos up to League day 7, low volume shown.
      await ranking.expectSelection({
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
      });
    },
  );
});
