import { dayZeros } from "./data/day-zero";
import {
  known,
  leagueWithItems,
  oneRiserOneFaller,
  daily,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";
import { settleStashItems, startStashPass } from "./backend/leagues";
import { StashPage } from "./pages/stash.page";

test("unchecking every selected League replaces the Risers and Fallers tables with Select a league to see its ranking.", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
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

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  const leagues = await ranking.openLeagues();
  await leagues
    .getByRole("checkbox", { name: league.name, exact: true })
    .click();

  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.getAll("league").join("|") === "" &&
      url.searchParams.has("league"),
  );
  await expect(ranking.noLeagueSelected).toBeVisible();
  await expect(ranking.table("Risers")).toHaveCount(0);
  await expect(ranking.table("Fallers")).toHaveCount(0);
  await ranking.layout.expectUnderNavbar(
    ranking.noLeagueSelected,
    "the note that no League is selected",
  );
});

test("a type with no items synced for the Rank by League replaces the Risers and Fallers tables with No {type} items synced for {league} yet.", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  // Every seeded item is a Currency item, so the League holds no Divination Card synced.
  const league = await seedLeague(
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

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await ranking.typeSelect.selectOption({ label: "Divination Card" });

  const noItemsSynced = ranking.noItemsSyncedNote(
    "Divination Card",
    league.name,
  );
  await expect(noItemsSynced).toBeVisible();
  await expect(ranking.table("Risers")).toHaveCount(0);
  await expect(ranking.table("Fallers")).toHaveCount(0);
  await ranking.layout.expectUnderNavbar(
    noItemsSynced,
    "the note that no items of the type are synced",
  );
});

test("switching the Base currency to Exalted while the Rank by League holds no Exalted Orb history replaces the Risers and Fallers tables with Exalted Orb history not synced for {league} yet.", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  // Only item-0 and item-1 are stored, so no Exalted Orb history is synced in this League.
  const league = await seedLeague(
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

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await ranking.segment("Base currency", "Exalted").click();

  const baseNotSynced = page
    .getByText(`Exalted Orb history not synced for ${league.name} yet.`, {
      exact: true,
    })
    .filter({ visible: true });
  await expect(baseNotSynced).toBeVisible();
  await expect(ranking.noLeagueSelected).toHaveCount(0);
  await expect(ranking.table("Risers")).toHaveCount(0);
  await expect(ranking.table("Fallers")).toHaveCount(0);
  await ranking.layout.expectUnderNavbar(
    baseNotSynced,
    "the note that the Base currency history is not synced",
  );
});

test('picking a type with no Stash items synced, "Skill Gem", replaces the tables with a note that none are synced for the League yet and why, and picking "Unique Weapon" again brings the ranking back', async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 1,
      synced: 1,
      start: known(dayZero),
      histories: [daily([1, 1, 1, 1])],
    }),
  );
  const weapons = {
    "stash-riser": daily([1, 1, 1, 2]),
    "stash-faller": daily([1, 1, 1, 0.5]),
  };
  // The pass lists every type up front, so the gem it has not reached yet is stored, with no history.
  await startStashPass({
    seed: league,
    itemIds: Object.keys(weapons),
    items: [{ itemId: "stash-gem", type: "SkillGem" }],
  });
  await settleStashItems({ seed: league, histories: weapons });
  const weaponRanking = {
    base: "Divine",
    type: "Unique Weapon",
    upToDay: 3,
    fewListingsShown: false,
    rankBy: league.name,
    leagues: [league.name],
    itemsMatching: "stash-",
    risers: [{ item: "stash-riser", change: "+100%" }],
    fallers: [{ item: "stash-faller", change: "-50%" }],
  } as const;
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  await stash.expectSelection(weaponRanking);

  await ranking.typeSelect.selectOption({ label: "Skill Gem" });

  await expect(
    ranking.noItemsSyncedNote("Skill Gem", league.name),
    "the trader is told the League has no Skill Gem synced yet",
  ).toBeVisible();
  await expect(
    ranking
      .tablesColumn()
      .getByText(
        "The sync stores Stash items after Exchange items, type by type. Pick another type or league meanwhile.",
        { exact: true },
      ),
    "the trader is told why, and what to do meanwhile",
  ).toBeVisible();
  for (const table of ["Risers", "Fallers"] as const) {
    await expect(
      ranking.table(table),
      `no ${table} table stands beside the note`,
    ).toHaveCount(0);
  }

  await ranking.typeSelect.selectOption({ label: "Unique Weapon" });

  await stash.expectSelection(weaponRanking);
});
