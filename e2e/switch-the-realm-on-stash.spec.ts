import { dayZeros } from "./data/day-zero";
import { daily, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { Navbar } from "./pages/navbar.page";
import { RankingPage } from "./pages/ranking.page";
import { settleStashItems, startStashPass } from "./backend/leagues";
import { StashPage } from "./pages/stash.page";

test("pressing \"PoE 2\" on PoE 1's Stash page opens PoE 2's Stash page, marked, which lists PoE 2's stash types and no other and ranks its League's Unique Weapons by Change, and still does once reloaded", async ({
  page,
  withSoleLeagues,
}) => {
  const [dayZero] = dayZeros(1);
  // Named out of rank order, so only a ranking by Change lists the risers this way round.
  const histories = {
    "poe2-stash-0": daily([1, 1, 1, 1.5]),
    "poe2-stash-1": daily([1, 1, 1, 3]),
    "poe2-stash-2": daily([1, 1, 1, 0.8]),
    "poe2-stash-3": daily([1, 1, 1, 0.5]),
  };
  const poe2StashTypes = [
    "Unique Weapons",
    "Unique Armours",
    "Unique Accessories",
    "Unique Flasks",
    "Unique Charms",
    "Unique Jewels",
    "Unique Sanctum Relics",
    "Unique Tablets",
    "Precursor Tablets",
  ];
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);
  const stash = new StashPage(ranking);

  await withSoleLeagues(
    [
      leagueWithItems({
        realm: "poe2",
        standing: "current",
        listed: 1,
        synced: 1,
        start: known(dayZero),
        histories: [daily([1, 1, 1, 1])],
      }),
    ],
    "PoE 2 Stash",
    async ([league]) => {
      await startStashPass({
        seed: league,
        items: Object.keys(histories).map((itemId) => ({
          itemId,
          type: "UniqueWeapons",
        })),
      });
      await settleStashItems({
        seed: league,
        type: "UniqueWeapons",
        histories,
      });
      const poe2Ranking = {
        base: "Divine",
        type: "Unique Weapons",
        upToDay: 3,
        fewListingsShown: false,
        rankBy: league.name,
        leagues: [league.name],
        itemsMatching: "poe2-stash-",
        risers: [
          { item: "poe2-stash-1", change: "+200%" },
          { item: "poe2-stash-0", change: "+50%" },
        ],
        fallers: [
          { item: "poe2-stash-3", change: "-50%" },
          { item: "poe2-stash-2", change: "-20%" },
        ],
      } as const;

      await ranking.goto(undefined, "/poe1/stash");
      await navbar.realm("PoE 2").click();

      for (const arrival of ["the switch", "a reload"]) {
        if (arrival === "a reload") await ranking.reload();

        await expect(
          page,
          `the address is PoE 2's Stash page after ${arrival}`,
        ).toHaveURL((url) => url.pathname === "/poe2/stash");
        await navbar.expectRealmSelected("PoE 2");
        await navbar.expectCurrentPage("Stash");
        await expect(
          ranking.typeSelect.getByRole("option"),
          `the Type select lists PoE 2's stash types and no other after ${arrival}`,
        ).toHaveText(poe2StashTypes);
        await stash.expectSelection(poe2Ranking);
      }
    },
  );
});
