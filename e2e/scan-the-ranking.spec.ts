import { dayZeros } from "./data/day-zero";
import {
  daily,
  fourItemsInThreeLeagues,
  known,
  leagueWithItems,
  oneRiserOneFaller,
} from "./data/league";
import { expect, test } from "./fixtures/league-store";
import { servePoeCdnArtwork } from "./fixtures/poe-cdn-artwork";
import { type ExpectedSelection, RankingPage } from "./pages/ranking.page";
import { Navbar } from "./pages/navbar.page";

test("a fresh visit opens on PoE 1 in Divine for Currency, the current and previous leagues up to day 3 without low volume, ranked by the current league in Risers beside Fallers, nothing selected", async ({
  page,
  withSoleLeagues,
}) => {
  const [currentDay, previousDay, olderDay] = dayZeros(3);
  const seeds = [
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
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 0,
      synced: 0,
      start: known(olderDay),
    }),
  ] as const;
  const ranking = new RankingPage(page);
  const navbar = new Navbar(page);

  await withSoleLeagues(
    seeds,
    "fresh-visit",
    async ([current, previous, older]) => {
      await ranking.goto();

      await expect(navbar.realm("PoE 1")).toBeChecked();
      await expect(ranking.segment("Base currency", "Divine")).toBeChecked();
      await expect(ranking.typeSelect).toHaveValue("Currency");
      await expect(ranking.upToDay).toHaveValue("3");
      await expect(ranking.lowVolumeSwitch).not.toBeChecked();

      const leagues = await ranking.openLeagues();
      await expect(
        leagues.getByRole("checkbox", { name: current.name, exact: true }),
      ).toBeChecked();
      await expect(
        leagues.getByRole("checkbox", { name: previous.name, exact: true }),
      ).toBeChecked();
      await expect(
        leagues.getByRole("checkbox", { name: older.name, exact: true }),
      ).not.toBeChecked();
      await page.keyboard.press("Escape");

      await expect(ranking.activeRankByTab()).toHaveAccessibleName(
        current.name,
      );

      await expect(ranking.itemRow("Risers", "item-0")).toBeVisible();
      await expect(ranking.itemRow("Fallers", "item-1")).toBeVisible();
      await expect(ranking.selectedRows).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("complementary")).toHaveCount(0);

      await ranking.layout.expectTablesSideBySide();
    },
  );
});

test("each row shows the item's icon, name, Change, volume, a sparkline over the Window and one rank chip per other selected League", async ({
  page,
  seedLeague,
}) => {
  const [rankByDay, risersElsewhereDay, fallersElsewhereDay] = dayZeros(3);
  const rankBy = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 3,
      synced: 3,
      start: known(rankByDay),
      histories: [
        daily([1, 1.5, 2, 2.84], 1500),
        daily([1, 1.2, 1.3, 1.5]),
        daily([1, 0.9, 0.8, 0.63]),
      ],
    }),
  );
  // item-0 rises least of three here, so it ranks third among the risers; item-2 second.
  const risersElsewhere = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 3,
      synced: 3,
      start: known(risersElsewhereDay),
      histories: [
        daily([1, 1.05, 1.1, 1.2]),
        daily([1, 1.3, 1.6, 1.8]),
        daily([1, 1.2, 1.4, 1.5]),
      ],
    }),
  );
  // item-0 is captured with no trade here; item-2 falls less than item-1, so it ranks second among the fallers.
  const fallersElsewhere = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "ended",
      listed: 3,
      synced: 3,
      start: known(fallersElsewhereDay),
      histories: [[], daily([1, 0.8, 0.7, 0.6]), daily([1, 0.9, 0.85, 0.8])],
    }),
  );
  const ranking = new RankingPage(page);
  await servePoeCdnArtwork(page);

  await ranking.goto({
    leagues: [rankBy.name, risersElsewhere.name, fallersElsewhere.name],
    rankBy: rankBy.name,
  });

  const riser = ranking.row("Risers", "item-0");
  const riserArtwork = ranking.itemArtwork(riser, "item-0");
  await expect(riserArtwork).toHaveJSProperty(
    "src",
    "https://web.poecdn.com/gen/image/item-0.png",
  );
  await expect(riserArtwork).toHaveJSProperty("naturalWidth", 1);
  await expect(riser.getByText("item-0", { exact: true })).toBeVisible();
  await expect(await ranking.cell("Risers", "item-0", "Change")).toHaveText(
    "+184%",
  );
  await expect(await ranking.cell("Risers", "item-0", "Volume")).toHaveText(
    "1.5K",
  );
  await expect(
    riser.getByRole("img", { name: "item-0 rate, day 0 to 3", exact: true }),
  ).toBeVisible();
  await expect(
    await ranking.cell("Risers", "item-0", risersElsewhere.name),
  ).toHaveText("▲3");
  await expect(
    await ranking.cell("Risers", "item-0", fallersElsewhere.name),
  ).toHaveText("–");

  const faller = ranking.row("Fallers", "item-2");
  const fallerArtwork = ranking.itemArtwork(faller, "item-2");
  await expect(fallerArtwork).toHaveJSProperty(
    "src",
    "https://web.poecdn.com/gen/image/item-2.png",
  );
  await expect(fallerArtwork).toHaveJSProperty("naturalWidth", 1);
  await expect(faller.getByText("item-2", { exact: true })).toBeVisible();
  await expect(await ranking.cell("Fallers", "item-2", "Change")).toHaveText(
    "-37%",
  );
  await expect(await ranking.cell("Fallers", "item-2", "Volume")).toHaveText(
    "100",
  );
  await expect(
    faller.getByRole("img", { name: "item-2 rate, day 0 to 3", exact: true }),
  ).toBeVisible();
  await expect(
    await ranking.cell("Fallers", "item-2", risersElsewhere.name),
  ).toHaveText("▲2");
  await expect(
    await ranking.cell("Fallers", "item-2", fallersElsewhere.name),
  ).toHaveText("▼2");

  await ranking.itemRow("Risers", "item-0").click();

  const overviewArtwork = ranking.itemArtwork(
    ranking.overviewPanel.overview("item-0"),
    "item-0",
  );
  await expect(overviewArtwork).toHaveJSProperty(
    "src",
    "https://web.poecdn.com/gen/image/item-0.png",
  );
  await expect(overviewArtwork).toHaveJSProperty("naturalWidth", 1);
});

test("a PoE 2 item whose artwork poe.ninja lists on its asset host shows it from that URL, while an item listed with a CDN path still loads from the PoE CDN", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  const assetHostArtwork =
    "https://assets.poe.ninja/poe2/items/stackablecurrency/currencyaddmodtorare.webp";
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe2",
      standing: "current",
      listed: 2,
      synced: 2,
      start: known(dayZero),
      histories: oneRiserOneFaller,
      images: [assetHostArtwork],
    }),
  );
  const ranking = new RankingPage(page);
  await servePoeCdnArtwork(page);

  await ranking.goto({ leagues: [league.name], rankBy: league.name }, "/poe2");

  const riserArtwork = ranking.itemArtwork(
    ranking.row("Risers", "item-0"),
    "item-0",
  );
  await expect(riserArtwork).toHaveJSProperty("src", assetHostArtwork);
  await expect(riserArtwork).toHaveJSProperty("naturalWidth", 1);

  const fallerArtwork = ranking.itemArtwork(
    ranking.row("Fallers", "item-1"),
    "item-1",
  );
  await expect(fallerArtwork).toHaveJSProperty(
    "src",
    "https://web.poecdn.com/gen/image/item-1.png",
  );
  await expect(fallerArtwork).toHaveJSProperty("naturalWidth", 1);
});

test("Show low volume adds the items under the volume floor at their rank, each marked low volume, and turning it off removes them again", async ({
  page,
  seedLeague,
}) => {
  const [dayZero] = dayZeros(1);
  // item-1 rises between item-0 and item-2 but trades under the volume floor of 10 a day.
  const league = await seedLeague(
    leagueWithItems({
      realm: "poe1",
      standing: "current",
      listed: 3,
      synced: 3,
      start: known(dayZero),
      histories: [
        daily([1, 1.3, 1.6, 2]),
        daily([1, 1.2, 1.4, 1.5], 5),
        daily([1, 1.1, 1.15, 1.2]),
      ],
    }),
  );
  const ranking = new RankingPage(page);
  const riserNames = ranking.table("Risers").getByRole("rowheader");

  await ranking.goto({ leagues: [league.name], rankBy: league.name });

  await expect(riserNames).toHaveText([/item-0/, /item-2/]);

  await ranking.toggleLowVolume();

  await expect(riserNames).toHaveText([/item-0/, /item-1/, /item-2/]);
  await expect(await ranking.cell("Risers", "item-1", "#")).toHaveText("2");
  await expect(
    ranking.row("Risers", "item-1").getByText("low volume", { exact: true }),
  ).toBeVisible();

  await ranking.toggleLowVolume();

  await expect(riserNames).toHaveText([/item-0/, /item-2/]);
});

test("below the navbar, PoE 1's Currency and then its Divination Cards rank in Risers beside Fallers with each Change over days 0 to 3, none of it under the navbar", async ({
  page,
  withSoleLeagues,
}) => {
  const [dayZero] = dayZeros(1);
  // item-0 to item-3 are Currency and item-4 to item-7 Divination Cards, with Changes and an order of their own.
  const seed = leagueWithItems({
    realm: "poe1",
    standing: "current",
    listed: 8,
    synced: 8,
    start: known(dayZero),
    types: [
      "Currency",
      "Currency",
      "Currency",
      "Currency",
      "DivinationCard",
      "DivinationCard",
      "DivinationCard",
      "DivinationCard",
    ],
    histories: [...fourItemsInThreeLeagues.a, ...fourItemsInThreeLeagues.b],
  });
  const ranking = new RankingPage(page);

  await withSoleLeagues(
    [seed],
    "ranking below the navbar",
    async ([league]) => {
      const defaults = {
        base: "Divine",
        upToDay: 3,
        lowVolumeShown: false,
        rankBy: league.name,
        leagues: [league.name],
        itemsMatching: "item-",
      } as const;
      const currency: ExpectedSelection = {
        ...defaults,
        risers: [
          { item: "item-0", change: "+100%" },
          { item: "item-1", change: "+50%" },
        ],
        fallers: [
          { item: "item-2", change: "-50%" },
          { item: "item-3", change: "-20%" },
        ],
      };
      const divinationCards: ExpectedSelection = {
        ...defaults,
        risers: [
          { item: "item-5", change: "+200%" },
          { item: "item-4", change: "+25%" },
        ],
        fallers: [
          { item: "item-7", change: "-75%" },
          { item: "item-6", change: "-10%" },
        ],
      };

      await ranking.goto();

      await ranking.expectSelection(currency);
      await ranking.layout.expectTablesSideBySide();
      await ranking.layout.expectBelowNavbar();

      await ranking.typeSelect.selectOption({ label: "Divination Card" });

      await ranking.expectSelection(divinationCards);
      await ranking.layout.expectTablesSideBySide();
      await ranking.layout.expectBelowNavbar();
    },
  );
});
