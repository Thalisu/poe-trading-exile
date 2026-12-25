import { dayZeros } from "./data/day-zero";
import {
  chaosAtAHundredthOver,
  daily,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { Navbar } from "./pages/navbar.page";
import { expectAddressOnExchangePage } from "./pages/address";
import { rankInChaosWithLowVolumeUpTo } from "./pages/ranking.flows";
import { RankingPage } from "./pages/ranking.page";

test("switching the Realm to PoE 2 resets the Leagues to its current and previous ones ranked by the current one, lists its types and ranks its items", async ({
  page,
  seedLeague,
  withSoleLeagues,
}) => {
  const [currentDay, previousDay] = dayZeros(2);
  const poe1Current = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(currentDay),
      histories: oneRiserOneFaller,
      itemPrefix: "poe1-item",
    }),
  );
  const poe1Previous = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(previousDay),
      histories: oneRiserOneFaller,
      itemPrefix: "poe1-item",
    }),
  );
  const poe2 = [
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(currentDay),
      histories: oneRiserOneFaller,
      itemPrefix: "poe2-item",
    }),
    leagueWithItems({
      realm: "poe2",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(previousDay),
      histories: oneRiserOneFaller,
      itemPrefix: "poe2-item",
    }),
  ] as const;
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);

  await withSoleLeagues(
    poe2,
    "PoE 2 default",
    async ([poe2Current, poe2Previous]) => {
      await ranking.goto();

      await navbar.realm("PoE 2").click();

      await expect(ranking.activeRankByTab()).toHaveAccessibleName(
        poe2Current.name,
      );

      const leagues = await ranking.openLeagues();
      await expect(
        leagues.getByRole("checkbox", { name: poe2Current.name, exact: true }),
      ).toBeChecked();
      await expect(
        leagues.getByRole("checkbox", { name: poe2Previous.name, exact: true }),
      ).toBeChecked();
      await expect(
        leagues.getByRole("checkbox", { checked: true }),
      ).toHaveCount(2);
      await expect(
        leagues.getByRole("checkbox", { name: poe1Current.name, exact: true }),
      ).toHaveCount(0);
      await expect(
        leagues.getByRole("checkbox", { name: poe1Previous.name, exact: true }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");

      await expect(
        ranking.typeSelect.getByRole("option", { name: "Runes", exact: true }),
      ).toBeAttached();
      await expect(
        ranking.typeSelect.getByRole("option", {
          name: "Soul Cores",
          exact: true,
        }),
      ).toBeAttached();
      await expect(
        ranking.typeSelect.getByRole("option", {
          name: "Divination Card",
          exact: true,
        }),
      ).toHaveCount(0);

      // A full list of rows, so no PoE 1 item survives whichever PoE 1 Leagues the fresh visit ranked.
      await expect(ranking.table("Risers").getByRole("rowheader")).toHaveText([
        /poe2-item-0/,
      ]);
      await expect(ranking.table("Fallers").getByRole("rowheader")).toHaveText([
        /poe2-item-1/,
      ]);
    },
  );
});

test('switching the Realm to PoE 2 from a PoE 1 page on Chaos, "Up to day" past PoE 2\'s Leagues, low volume shown, Divination Card and an open overview keeps Chaos and low volume, bounds "Up to day" to PoE 2\'s longest default League, opens its default type and Leagues and closes the overview', async ({
  page,
  seedLeague,
  withSoleLeagues,
}) => {
  const [poe1Day, poe2CurrentDay, poe2PreviousDay] = dayZeros(3);
  // Nine League days, so "Up to day" reaches 7, past PoE 2's longest default League.
  const poe1League = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(poe1Day),
      types: ["DivinationCard", "DivinationCard"],
      histories: [
        daily([1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2]),
        daily([1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6, 0.5]),
      ],
      secondaryHistory: chaosAtAHundredthOver(9),
    }),
  );
  // PoE 2 holds items under the same ids as PoE 1's, so an overview carried over the switch would reopen on item-0.
  // Its current League runs to League day 5, its previous one to day 3: day 5 is the bound. item-2 trades under the
  // volume floor, so it ranks only while low volume is shown.
  const poe2 = [
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 3,
      synced: 3,
      start: known(poe2CurrentDay),
      histories: [
        daily([1, 1.2, 1.5, 2, 2.5, 3]),
        daily([1, 0.9, 0.7, 0.5, 0.4, 0.25]),
        daily([1, 1, 1, 1, 1, 1.1], 5),
      ],
      secondaryHistory: chaosAtAHundredthOver(6),
    }),
    leagueWithItems({
      realm: "poe2",
      standing: "ended",
      listed: 2,
      synced: 2,
      start: known(poe2PreviousDay),
      histories: oneRiserOneFaller,
    }),
  ] as const;
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);

  await withSoleLeagues(
    poe2,
    "PoE 2 default",
    async ([poe2Current, poe2Previous]) => {
      await ranking.goto({
        leagues: [poe1League.name],
        rankBy: poe1League.name,
      });

      await rankInChaosWithLowVolumeUpTo(page, ranking, 7);
      await ranking.typeSelect.selectOption({ label: "Divination Card" });
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("type") === "DivinationCard",
      );
      await ranking.itemRow("Risers", "item-0").click();
      await ranking.expectOverviewOn("Risers", "item-0", "opening item-0");

      await navbar.realm("PoE 2").click();

      await expect(page).toHaveURL((url) => url.pathname === "/poe2");
      expectAddressOnExchangePage(page, "poe2", "switching the Realm");
      await expect(navbar.realm("PoE 2")).toBeChecked();
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await ranking.expectSelection({
        base: "Chaos",
        upToDay: 5,
        lowVolumeShown: true,
        rankBy: poe2Current.name,
        leagues: [poe2Current.name, poe2Previous.name],
        itemsMatching: "item-",
        risers: [
          { item: "item-0", change: "+200%" },
          { item: "item-2", change: "+10%", lowVolume: true },
        ],
        fallers: [{ item: "item-1", change: "-75%" }],
      });
      await expect(page.getByRole("complementary")).toHaveCount(0);
      await expect(ranking.selectedRows).toHaveCount(0);
    },
  );
});

test('switching the Realm to PoE 2 and back to PoE 1 opens the Exchange page of each, marked in the navbar, with Chaos, "Up to day" 2 and low volume shown as they were, Currency kept where it was asked for and PoE 2\'s Runes opening PoE 1 on Currency', async ({
  page,
  withSoleLeagues,
}) => {
  const [poe1Day, poe2Day] = dayZeros(2);
  // Four League days in each Realm, so both hold "Up to day" 2 and neither opens on it: the default is day 3. item-2 trades
  // under the volume floor, so it ranks only while low volume is shown. item-3 is of another type than Currency in each
  // Realm, Essence and Runes, so it ranks only if a switch opens on that type.
  const poe1 = [
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(poe1Day),
      types: ["Currency", "Currency", "Currency", "Essence"],
      histories: [
        ...oneRiserOneFaller,
        daily([1, 1, 1.1, 1.4], 5),
        daily([1, 1.3, 1.6, 1.9]),
      ],
      itemPrefix: "poe1-item",
      secondaryHistory: chaosAtAHundredthOver(4),
    }),
  ] as const;
  const poe2 = [
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(poe2Day),
      types: ["Currency", "Currency", "Currency", "Runes"],
      histories: [
        daily([1, 2, 3, 4]),
        daily([1, 0.8, 0.6, 0.4]),
        daily([1, 1, 1.2, 1.5], 5),
        daily([1, 1.3, 1.6, 1.9]),
      ],
      itemPrefix: "poe2-item",
      secondaryHistory: chaosAtAHundredthOver(4),
    }),
  ] as const;
  const settings = {
    base: "Chaos",
    upToDay: 2,
    lowVolumeShown: true,
    itemsMatching: "item-",
  } as const;
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);

  // Both Realms are held alone, since each switch opens the Realm's default Leagues and another flow's could take them
  // over; PoE 1 first, as every flow takes the PoE 1 lock before the PoE 2 one.
  await withSoleLeagues(poe1, "PoE 1 default", ([poe1League]) =>
    withSoleLeagues(poe2, "PoE 2 default", async ([poe2League]) => {
      await ranking.goto();

      await rankInChaosWithLowVolumeUpTo(page, ranking, 2);
      // Currency is also what each Realm opens on, so it is picked back from Essence to be asked for.
      await ranking.typeSelect.selectOption({ label: "Essence" });
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("type") === "Essence",
      );
      await ranking.typeSelect.selectOption({ label: "Currency" });
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("type") === "Currency",
      );

      await navbar.realm("PoE 2").click();

      await expect(page).toHaveURL((url) => url.pathname === "/poe2");
      expect(
        new URL(page.url()).searchParams.get("type"),
        "PoE 2's address still asks for the type picked on PoE 1",
      ).toBe("Currency");
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await navbar.expectRealmSelected("PoE 2");
      await navbar.expectCurrentPage("Exchange");
      await ranking.expectSelection({
        ...settings,
        rankBy: poe2League.name,
        leagues: [poe2League.name],
        risers: [
          { item: "poe2-item-0", change: "+200%" },
          { item: "poe2-item-2", change: "+20%", lowVolume: true },
        ],
        fallers: [{ item: "poe2-item-1", change: "-40%" }],
      });

      await ranking.typeSelect.selectOption({ label: "Runes" });
      await expect(page).toHaveURL(
        (url) => url.searchParams.get("type") === "Runes",
      );

      await navbar.realm("PoE 1").click();

      await expect(page).toHaveURL((url) => url.pathname === "/poe1");
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await navbar.expectRealmSelected("PoE 1");
      await navbar.expectCurrentPage("Exchange");
      await ranking.expectSelection({
        ...settings,
        rankBy: poe1League.name,
        leagues: [poe1League.name],
        risers: [
          { item: "poe1-item-0", change: "+50%" },
          { item: "poe1-item-2", change: "+10%", lowVolume: true },
        ],
        fallers: [{ item: "poe1-item-1", change: "-30%" }],
      });
    }),
  );
});
