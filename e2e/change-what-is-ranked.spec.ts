import { dayZeros } from "./data/day-zero";
import {
  daily,
  fourItemsInThreeLeagues,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";

test("picking Chaos as Base currency recomputes every Change and sparkline in chaos and re-sorts the Risers and the Fallers", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(dayZero),
      // Rates in divine. Divine doubles against chaos over the Window, so every item gains twice as much in chaos,
      // except item-1, first traded on day 2, which only catches divine's rise from 160 to 200 chaos.
      histories: [
        daily([1, 1.1, 1.2, 1.5]),
        [
          { day: 2, rate: 1, volume: 100 },
          { day: 3, rate: 1.6, volume: 100 },
        ],
        daily([1, 0.9, 0.8, 0.75]),
        daily([1, 0.8, 0.6, 0.4]),
      ],
      secondaryHistory: daily(
        [100, 125, 160, 200].map((divineInChaos) => 1 / divineInChaos),
      ),
    }),
  );
  const ranking = new RankingPage(page);
  // The seeded items only: the chaos item itself ranks among them too.
  const risers = ranking.rowHeaders("Risers").filter({ hasText: "item-" });
  const fallers = ranking.rowHeaders("Fallers").filter({ hasText: "item-" });

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await expect(risers).toHaveText([/item-1/, /item-0/]);
  await expect(fallers).toHaveText([/item-3/, /item-2/]);

  await ranking.segment("Base currency", "Chaos").click();

  await expect(risers).toHaveText([/item-0/, /item-1/, /item-2/]);
  await expect(fallers).toHaveText([/item-3/]);
  await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
    "+200%",
  );
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+100%",
  );
  await expect(await ranking.cell("Risers", "item-2", "Change")).toHaveText(
    "+50%",
  );
  await expect(await ranking.cell("Fallers", "item-3", "Change")).toHaveText(
    "-20%",
  );
  // item-2 falls in divine yet rises in chaos, so its line now ends at its highest rate.
  await expect
    .poll(() => ranking.sparklineEnd("Risers", "item-2"))
    .toBeLessThan(0.5);
});

test("on PoE 2, picking Chaos as Base currency ranks the Divine Orb among the Risers with its Change in chaos, while the Divine Base currency ranks it in neither table", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(dayZero),
      // Rates in divine, which doubles from 100 to 200 chaos over the Window, so item-1 still falls in chaos.
      histories: [daily([1, 1.2, 1.5, 2]), daily([1, 0.8, 0.5, 0.25])],
      secondaryHistory: daily(
        [100, 125, 160, 200].map((divineInChaos) => 1 / divineInChaos),
      ),
      primaryName: "Divine Orb",
    }),
  );
  const ranking = new RankingPage(page);
  // Every row but the chaos item's own, which ranks among them too.
  const ranked = { hasText: /item-|Divine Orb/ };
  const risers = ranking.rowHeaders("Risers").filter(ranked);
  const fallers = ranking.rowHeaders("Fallers").filter(ranked);

  await ranking.goto({ leagues: [league.name], rankBy: league.name }, "/poe2");

  await expect(ranking.segment("Base currency", "Divine")).toBeChecked();
  // Full lists of rows, so the Divine Orb is in neither table.
  await expect(risers).toHaveText([/item-0/]);
  await expect(fallers).toHaveText([/item-1/]);

  await ranking.segment("Base currency", "Chaos").click();

  await expect(risers).toHaveText([/item-0/, /Divine Orb/]);
  await expect(fallers).toHaveText([/item-1/]);
  await expect(await ranking.cell("Risers", "Divine Orb", "Change")).toHaveText(
    "+100%",
  );
});

test("the PoE 1 Type select lists PoE 1's types, and picking Essence ranks every Essence item of the League and no Currency item", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 6,
      synced: 6,
      start: known(dayZero),
      // item-0 and item-1 are Currency, one rising and one falling; item-2 to item-5 are Essence, two rising and two falling.
      types: [
        "Currency",
        "Currency",
        "Essence",
        "Essence",
        "Essence",
        "Essence",
      ],
      histories: [
        ...oneRiserOneFaller,
        daily([1, 1.4, 1.8, 2]),
        daily([1, 1.1, 1.3, 1.5]),
        daily([1, 0.8, 0.6, 0.4]),
        daily([1, 0.95, 0.9, 0.8]),
      ],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  for (const type of ["Currency", "Fragment", "Essence", "Divination Card"]) {
    await expect(
      ranking.typeSelect.getByRole("option", { name: type, exact: true }),
    ).toBeAttached();
  }
  await expect(
    ranking.typeSelect.getByRole("option", { name: "Runes", exact: true }),
  ).toHaveCount(0);

  await ranking.typeSelect.selectOption({ label: "Essence" });

  // Full lists of rows, so neither table drops an Essence item nor keeps a Currency one.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-2/, /item-3/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-4/, /item-5/]);
});

test('setting "Up to day" to 7 recomputes every Change from Day 0 to League day 7 and re-ranks the Risers and the Fallers by it', async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 3,
      synced: 3,
      start: known(dayZero),
      // Eight League days, so the stepper reaches day 7. item-0 leads the Risers at day 3 yet falls by day 7;
      // item-1 trails it at day 3 and leads at day 7; item-2 falls hardest at day 3 and recovers part of it by day 7.
      histories: [
        daily([1, 1.5, 2, 3, 2.5, 2, 1.5, 0.5]),
        daily([1, 1.1, 1.2, 1.5, 2, 3, 3.5, 4]),
        daily([1, 0.8, 0.6, 0.4, 0.5, 0.6, 0.7, 0.8]),
      ],
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/, /item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-2/]);

  await ranking.upToDay.fill("7");

  await expect(ranking.columnHeader("Risers", "Day 0–7")).toBeVisible();
  await expect(ranking.columnHeader("Fallers", "Day 0–7")).toBeVisible();
  // Full lists of rows, so item-0 has left the Risers for the Fallers rather than showing in both.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-0/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+300%",
  );
  await expect(await ranking.cell("Fallers", "item-0", "Change")).toHaveText(
    "-50%",
  );
  await expect(await ranking.cell("Fallers", "item-2", "Change")).toHaveText(
    "-20%",
  );
});

test('clicking another League\'s "Rank by" tab ranks the Risers and the Fallers by that League, and the chip columns show every other selected League', async ({
  page,
  seedLeague,
}) => {
  const [leagueADay, leagueBDay, leagueCDay] = dayZeros(3);
  const leagueA = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(leagueADay),
      histories: fourItemsInThreeLeagues.a,
    }),
  );
  const leagueB = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(leagueBDay),
      histories: fourItemsInThreeLeagues.b,
    }),
  );
  const leagueC = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 4,
      synced: 4,
      start: known(leagueCDay),
      histories: fourItemsInThreeLeagues.c,
    }),
  );
  const ranking = new RankingPage(page);

  await ranking.goto({
    leagues: [leagueA.name, leagueB.name, leagueC.name],
    rankBy: leagueA.name,
  });

  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-0/, /item-1/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-2/, /item-3/]);

  await ranking.rankByTab(leagueB.name).click();

  await expect(ranking.activeRankByTab()).toHaveAccessibleName(leagueB.name);
  // Full lists of rows, in B's order rather than A's.
  await expect(ranking.rowHeaders("Risers")).toHaveText([/item-1/, /item-0/]);
  await expect(ranking.rowHeaders("Fallers")).toHaveText([/item-3/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "Change")).toHaveText(
    "+200%",
  );
  await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
    "+25%",
  );
  await expect(await ranking.cell("Fallers", "item-3", "Change")).toHaveText(
    "-75%",
  );
  await expect(await ranking.cell("Fallers", "item-2", "Change")).toHaveText(
    "-10%",
  );
  for (const table of ["Risers", "Fallers"] as const) {
    await expect(ranking.columnHeader(table, leagueA.name)).toBeVisible();
    await expect(ranking.columnHeader(table, leagueC.name)).toBeVisible();
    await expect(ranking.columnHeader(table, leagueB.name)).toHaveCount(0);
  }
});
