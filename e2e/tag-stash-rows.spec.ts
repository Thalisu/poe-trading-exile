import { settleStashItems, startStashPass } from "./backend/leagues";
import { dayZeros } from "./data/day-zero";
import { daily, known, leagueWithItems } from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { RankingPage } from "./pages/ranking.page";
import { StashPage } from "./pages/stash.page";

test('two Stash items of one name are two rows, each with its own Change, and only the one with a variant shows it, "6 links", in a tag beside its name', async ({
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
  const name = "Kaom's Heart";
  await startStashPass({
    seed: league,
    items: [
      { itemId: "1042", type: "UniqueWeapon", name },
      { itemId: "1043", type: "UniqueWeapon", name, variant: "6 links" },
    ],
  });
  await settleStashItems({
    seed: league,
    histories: {
      "1042": daily([1, 1, 1, 1.5]),
      "1043": daily([1, 1, 1, 3]),
    },
  });
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  const rows = ranking.row("Risers", name);
  await expect(rows, `each ${name} has a row of its own`).toHaveCount(2);
  // The rows share their name, so each is known by its rank: the linked one gained more and comes first.
  const linked = rows.nth(0);
  const unlinked = rows.nth(1);
  await expect(
    await ranking.cellOf("Risers", linked, "Change"),
    `the first ${name} has the Change of the one with 6 links`,
  ).toHaveText("+200%");
  await expect(
    await ranking.cellOf("Risers", unlinked, "Change"),
    `the second ${name} has the Change of the one priced as one`,
  ).toHaveText("+50%");
  await expect(
    stash.tags(linked),
    `the ${name} with 6 links is tagged with its variant`,
  ).toHaveText(["6 links"]);
  await ranking.layout.expectRightOnTheSameLine(
    linked.getByRole("rowheader").getByText(name, { exact: true }),
    stash.tags(linked),
  );
  await expect(
    stash.tags(unlinked),
    `the ${name} priced as one has no tag`,
  ).toHaveCount(0);
});

test('a Stash item first listed on day 2 is tagged "from day 2" and its Change counts from that day, and one listed since Day 0 has no such tag', async ({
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
  // The page ignores an overview item whose id is not a number.
  const late = {
    itemId: "2061",
    type: "UniqueWeapon",
    name: "Starforge",
  } as const;
  const onTime = {
    itemId: "2062",
    type: "UniqueWeapon",
    name: "Voidforge",
  } as const;
  await startStashPass({ seed: league, items: [late, onTime] });
  await settleStashItems({
    seed: league,
    histories: {
      [late.itemId]: daily([1, 1, 2, 3]).slice(2),
      [onTime.itemId]: daily([1, 1, 2, 4]),
    },
  });
  const ranking = new RankingPage(page);
  const stash = new StashPage(ranking);

  await stash.goto({ leagues: [league.name], rankBy: league.name });

  await expect(
    stash.tags(ranking.row("Risers", late.name)),
    `${late.name} says the day it was first listed`,
  ).toHaveText(["from day 2"]);
  await expect(
    await ranking.cell("Risers", late.name, "Change"),
    `the Change of ${late.name} counts from day 2`,
  ).toHaveText("+50%");
  await expect(
    await ranking.cell("Risers", onTime.name, "Change"),
    `the Change of ${onTime.name} counts from Day 0`,
  ).toHaveText("+300%");
  await expect(
    stash
      .tags(ranking.row("Risers", onTime.name))
      .filter({ hasText: "from day" }),
    `${onTime.name}, listed since Day 0, has no late tag`,
  ).toHaveCount(0);
});
