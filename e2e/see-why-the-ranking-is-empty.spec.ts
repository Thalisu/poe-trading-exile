import { dayZeros } from "./data/day-zero";
import { known, leagueWithItems, oneRiserOneFaller } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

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

  const noItemsSynced = page
    .getByText(`No Divination Card items synced for ${league.name} yet.`, {
      exact: true,
    })
    .filter({ visible: true });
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
