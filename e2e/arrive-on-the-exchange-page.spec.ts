import { realmPagePath } from "@/lib/site/realm-pages";
import { dayZeros } from "./data/day-zero";
import {
  daily,
  known,
  leagueWithItems,
  type LeagueSeed,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { NotFoundPage } from "./pages/not-found.page";
import { Navbar } from "./pages/navbar.page";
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

test("each control change on PoE 1's Exchange page, and one on PoE 2's after the Realm switch, keeps the address under that Realm's Exchange page with no realm parameter", async ({
  page,
  seedLeague,
}) => {
  // item-0 rises and item-1 falls in Currency in both Leagues; item-2 and item-3 do the same in Essence, so an Essence ranking
  // still holds rows. Chaos stays at a hundredth of a Divine, so the Chaos Base currency still ranks them.
  const essenceToo = {
    realm: "poe1",
    listed: 4,
    synced: 4,
    types: ["Currency", "Currency", "Essence", "Essence"],
    histories: [...oneRiserOneFaller, ...oneRiserOneFaller],
    secondaryHistory: daily([0.01, 0.01, 0.01, 0.01]),
  } as const;
  const current = await seedLeague(
    leagueWithItems({
      ...essenceToo,
      standing: "current",
      start: known(currentDay),
    }),
  );
  const previous = await seedLeague(
    leagueWithItems({
      ...essenceToo,
      standing: "ended",
      start: known(previousDay),
    }),
  );
  // Seeded once PoE 1 is held, so every flow takes the PoE 1 lock before the PoE 2 one and none waits on the other.
  await seedLeague(
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(currentDay),
      histories: oneRiserOneFaller,
      itemPrefix: "poe2-item",
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [current.name, previous.name],
    rankBy: current.name,
  });

  // Each change writes the address the next one builds on, so each waits for its own to land before the address is read.
  await ranking.segment("Base currency", "Chaos").click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("base") === "chaos",
  );
  ranking.expectAddressOnExchangePage("poe1", "picking Chaos");

  await ranking.typeSelect.selectOption({ label: "Essence" });
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("type") === "Essence",
  );
  ranking.expectAddressOnExchangePage("poe1", "picking Essence");

  const leagues = await ranking.openLeagues();
  await leagues
    .getByRole("checkbox", { name: previous.name, exact: true })
    .uncheck();
  await expect(page).toHaveURL(
    (url) => !url.searchParams.getAll("league").includes(previous.name),
  );
  ranking.expectAddressOnExchangePage("poe1", "unchecking a League");

  await leagues
    .getByRole("checkbox", { name: previous.name, exact: true })
    .check();
  await expect(page).toHaveURL((url) =>
    url.searchParams.getAll("league").includes(previous.name),
  );
  ranking.expectAddressOnExchangePage("poe1", "checking a League");
  await page.keyboard.press("Escape");
  await expect(leagues).toBeHidden();

  await ranking.upToDay.fill("2");
  await expect(page).toHaveURL((url) => url.searchParams.get("upTo") === "2");
  ranking.expectAddressOnExchangePage("poe1", '"Up to day" 2');

  await ranking.toggleLowVolume();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("lowVolume") === "shown",
  );
  ranking.expectAddressOnExchangePage("poe1", "showing low volume");

  await ranking.rankByTab(previous.name).click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("rankBy") === previous.name,
  );
  ranking.expectAddressOnExchangePage("poe1", `"Rank by" ${previous.name}`);

  await ranking.itemRow("Risers", "item-2").click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("item") === "item-2",
  );
  ranking.expectAddressOnExchangePage("poe1", "opening item-2's row");

  await ranking.segment("Realm", "PoE 2").click();
  await expect(page).toHaveURL((url) => url.pathname === "/poe2");
  ranking.expectAddressOnExchangePage("poe2", "switching the Realm to PoE 2");

  await ranking.segment("Base currency", "Divine").click();
  await expect(page).toHaveURL(
    (url) => url.searchParams.get("base") === "divine",
  );
  ranking.expectAddressOnExchangePage("poe2", "picking Divine on PoE 2");
});

test("an address under an unknown Realm, bare or carrying a selection, shows the not-found page and no ranking", async ({
  page,
  seedLeague,
}) => {
  // A PoE 1 League with rows, so a fallback to PoE 1's data would put a ranking on screen.
  const poe1League = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(currentDay),
      histories: oneRiserOneFaller,
    }),
  );
  const ranking = new RankingPage(page);
  const notFound = new NotFoundPage(page);
  const selection = new URLSearchParams({
    league: poe1League.name,
    rankBy: poe1League.name,
  });

  for (const address of ["/poe3", `/poe3?${selection.toString()}`]) {
    await page.goto(address);

    await expect(
      notFound.reason,
      `${address} shows the not-found page`,
    ).toHaveText("Page not found.");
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

test("each Realm's Exchange page names the site once, in the navbar, with no masthead and no note about Day 0 under it", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const navbar = new Navbar(ranking);

  for (const realm of ["poe1", "poe2"] as const) {
    const address = realmPagePath({ realm, page: "exchange" });
    await page.goto(address);
    await expect(ranking.heading).toBeVisible();
    await expect(ranking.controls).toBeVisible();

    await expect(
      page.getByText(/Change from each league['\u2019]s Day 0, ranked/i),
      `${address} does not show the retired masthead's note`,
    ).toHaveCount(0);
    await expect(
      navbar.wordmark,
      `${address} names the site in the navbar`,
    ).toBeVisible();
    await expect(
      page.getByText("Trading Exile", { exact: true }),
      `${address} names the site nowhere but in the navbar`,
    ).toHaveCount(1);
  }
});

test("each Realm's ranking controls offer Base currency, Type, Leagues, Window and Show low volume, and leave the Realm to the navbar", async ({
  page,
}) => {
  const ranking = new RankingPage(page);
  const navbar = new Navbar(ranking);

  for (const realm of ["poe1", "poe2"] as const) {
    const address = realmPagePath({ realm, page: "exchange" });
    await page.goto(address);

    await expect(
      ranking.segment("Base currency", "Divine"),
      `${address} offers a Base currency`,
    ).toBeVisible();
    await expect(ranking.typeSelect, `${address} offers a Type`).toBeVisible();
    await expect(
      ranking.upToDay,
      `${address} offers the Window's last day`,
    ).toBeVisible();
    await expect(
      ranking.upToDay,
      `${address} labels the "Up to day" field as the Window`,
    ).toHaveAccessibleName(/^Window\b/);
    await expect(
      ranking.lowVolumeSwitch,
      `${address} offers "Show low volume"`,
    ).toBeVisible();
    await expect(
      await ranking.openLeagues(),
      `${address} offers the Leagues`,
    ).toBeVisible();

    await expect(
      navbar.realmSwitch,
      `${address} offers the Realm in the navbar`,
    ).toBeVisible();
    // By name and by text, so a Realm control of another shape, such as a select, is caught too.
    await expect(
      ranking.controls.getByRole("group", { name: "Realm", exact: true }),
      `${address} has no Realm group among the ranking controls`,
    ).toHaveCount(0);
    await expect(
      ranking.controls.getByText(/^(Realm|PoE [12])$/i),
      `${address} names no Realm among the ranking controls`,
    ).toHaveCount(0);
  }
});
