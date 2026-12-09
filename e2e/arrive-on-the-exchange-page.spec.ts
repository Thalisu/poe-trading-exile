import { dayZeros } from "./data/day-zero";
import {
  daily,
  known,
  leagueWithItems,
  type LeagueSeed,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { type ExpectedSelection, RankingPage } from "./pages/ranking.page";

const [currentDay, previousDay] = dayZeros(2);

const poe1CurrentAndPrevious = (): readonly [LeagueSeed, LeagueSeed] => [
  leagueWithItems({
    realm: "poe1",
    standing: "current",
    listed: 2,
    synced: 2,
    start: known(currentDay),
    histories: oneRiserOneFaller,
  }),
  leagueWithItems({
    realm: "poe1",
    standing: "ended",
    listed: 2,
    synced: 2,
    start: known(previousDay),
    histories: oneRiserOneFaller,
  }),
];

/** PoE 1's defaults over the two seeded Leagues: Divine, up to League day 3, low volume hidden, ranked by the current one. */
const poe1Defaults = (
  current: LeagueSeed,
  previous: LeagueSeed,
): ExpectedSelection => ({
  base: "Divine",
  upToDay: 3,
  lowVolumeShown: false,
  rankBy: current.name,
  leagues: [current.name, previous.name],
  // Full lists over every seeded item, PoE 2's "poe2-item-*" included, so none of the old link's items can rank here.
  itemsMatching: "item-",
  risers: [{ item: "item-0", change: "+100%" }],
  fallers: [{ item: "item-1", change: "-50%" }],
});

test("opening the site root lands on PoE 1's Exchange page with no query, at its defaults", async ({
  page,
  withSoleLeagues,
}) => {
  const ranking = new RankingPage(page);

  await withSoleLeagues(
    poe1CurrentAndPrevious(),
    "PoE 1 default",
    async ([current, previous]) => {
      await page.goto("/");

      await expect(page).toHaveURL(
        (url) => url.pathname === "/poe1" && url.search === "",
      );
      await ranking.untilInteractive();
      await expect(ranking.segment("Realm", "PoE 1")).toBeChecked();
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await ranking.expectSelection(poe1Defaults(current, previous));
    },
  );
});

test("an old link to the site root carrying the PoE 2 realm, a League, its Rank by and Chaos lands on PoE 1's Exchange page with no query, at its defaults", async ({
  page,
  seedLeague,
  withSoleLeagues,
}) => {
  const ranking = new RankingPage(page);

  await withSoleLeagues(
    poe1CurrentAndPrevious(),
    "PoE 1 default",
    async ([current, previous]) => {
      // Seeded once PoE 1 is held, so every flow takes the PoE 1 lock before the PoE 2 one and none waits on the other.
      // Its items move the other way, so its ranking would not pass for PoE 1's.
      const poe2League = await seedLeague(
        leagueWithItems({
          realm: "poe2",
          standing: "current",
          listed: 2,
          synced: 2,
          start: known(currentDay),
          histories: [daily([1, 0.9, 0.8, 0.75]), daily([1, 1.1, 1.2, 1.3])],
          itemPrefix: "poe2-item",
        }),
      );
      const oldLink = new URLSearchParams({
        realm: "poe2",
        league: poe2League.name,
        rankBy: poe2League.name,
        base: "chaos",
      });

      await page.goto(`/?${oldLink.toString()}`);

      await expect(page).toHaveURL(
        (url) => url.pathname === "/poe1" && url.search === "",
      );
      await ranking.untilInteractive();
      await expect(ranking.segment("Realm", "PoE 1")).toBeChecked();
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await ranking.expectSelection(poe1Defaults(current, previous));
    },
  );
});

test("a PoE 1 address carrying the PoE 2 realm in its query shows PoE 1's Exchange page and ignores the parameter", async ({
  page,
  seedLeague,
  withSoleLeagues,
}) => {
  const ranking = new RankingPage(page);

  await withSoleLeagues(
    poe1CurrentAndPrevious(),
    "PoE 1 default",
    async ([current, previous]) => {
      // Seeded once PoE 1 is held, so every flow takes the PoE 1 lock before the PoE 2 one and none waits on the other.
      // Its items move the other way, so its ranking would not pass for PoE 1's.
      const poe2League = await seedLeague(
        leagueWithItems({
          realm: "poe2",
          standing: "current",
          listed: 2,
          synced: 2,
          start: known(currentDay),
          histories: [daily([1, 0.9, 0.8, 0.75]), daily([1, 1.1, 1.2, 1.3])],
          itemPrefix: "poe2-item",
        }),
      );

      await page.goto("/poe1?realm=poe2");

      await ranking.untilInteractive();
      await expect(ranking.segment("Realm", "PoE 1")).toBeChecked();
      await expect(
        ranking.typeSelect.getByRole("option", {
          name: "Divination Card",
          exact: true,
        }),
      ).toBeAttached();
      await expect(
        ranking.typeSelect.getByRole("option", { name: "Runes", exact: true }),
      ).toHaveCount(0);
      await ranking.expectSelection(poe1Defaults(current, previous));
      const leagues = await ranking.openLeagues();
      await expect(
        leagues.getByRole("checkbox", { name: current.name, exact: true }),
      ).toBeVisible();
      await expect(
        leagues.getByRole("checkbox", { name: poe2League.name, exact: true }),
      ).toHaveCount(0);
    },
  );
});
