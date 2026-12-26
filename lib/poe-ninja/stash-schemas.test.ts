// @vitest-environment node
import { expect, test } from "vitest";
import { createPoeNinjaClient } from "@/lib/poe-ninja/client";
import { indexStateSchema } from "@/lib/poe-ninja/schemas";
import {
  indexStateLeague,
  type IndexState,
  type PoeNinjaScenario,
} from "@/test/factories/poe-ninja";
import { stashOverview } from "@/test/factories/stash";
import { fakeClock } from "@/test/mocks/clock";
import { fakePoeNinjaFetch } from "@/test/mocks/poe-ninja";

test.each([
  {
    realm: "poe1",
    type: "UniqueWeapon",
    served: [
      {
        id: 129648,
        name: "The Golden Charlatan",
        image: "/gen/image/aa11/bb22/TheGoldenCharlatan.png",
        baseType: "Lion Sword",
        links: 6,
        levelRequired: 65,
      },
      {
        id: 129640,
        name: "The Golden Charlatan",
        image: "/gen/image/aa11/bb22/TheGoldenCharlatan.png",
        baseType: "Lion Sword",
        levelRequired: 65,
      },
      {
        id: 130211,
        name: "Foulborn Quill Rain",
        image: "/gen/image/cc33/dd44/QuillRain.png",
        baseType: "Short Bow",
        variant: "Mana Bow",
        links: 6,
        levelRequired: 5,
      },
      {
        id: 23105,
        name: "Animosity",
        baseType: "Blunt Arrow Quiver",
        levelRequired: 60,
      },
    ],
    listed: [
      {
        itemId: "129648",
        name: "The Golden Charlatan",
        variant: "6 links",
        image: "/gen/image/aa11/bb22/TheGoldenCharlatan.png",
      },
      {
        itemId: "129640",
        name: "The Golden Charlatan",
        variant: null,
        image: "/gen/image/aa11/bb22/TheGoldenCharlatan.png",
      },
      {
        itemId: "130211",
        name: "Foulborn Quill Rain",
        variant: "Mana Bow, 6 links",
        image: "/gen/image/cc33/dd44/QuillRain.png",
      },
      { itemId: "23105", name: "Animosity", variant: null, image: null },
    ],
  },
  {
    realm: "poe1",
    type: "BaseType",
    served: [
      {
        id: 4401,
        name: "Onyx Amulet",
        image: "/gen/image/ee55/ff66/OnyxAmulet.png",
        variant: "Warlord",
        levelRequired: 83,
      },
      {
        id: 4404,
        name: "Onyx Amulet",
        image: "/gen/image/ee55/ff66/OnyxAmulet.png",
        variant: "Warlord",
        levelRequired: 86,
      },
    ],
    listed: [
      {
        itemId: "4401",
        name: "Onyx Amulet",
        variant: "Warlord, level 83",
        image: "/gen/image/ee55/ff66/OnyxAmulet.png",
      },
      {
        itemId: "4404",
        name: "Onyx Amulet",
        variant: "Warlord, level 86",
        image: "/gen/image/ee55/ff66/OnyxAmulet.png",
      },
    ],
  },
  {
    realm: "poe2",
    type: "UniqueWeapons",
    served: [
      {
        id: 730,
        name: "Runeseeker's Call",
        image: "/gen/image/1a2b/3c4d/RunicDiviner.png",
        baseType: "Runic Fork",
        levelRequired: 90,
      },
      {
        id: 731,
        name: "Runeseeker's Call",
        image: "/gen/image/1a2b/3c4d/RunicDiviner.png",
        baseType: "Runemastered Runic Fork",
        levelRequired: 90,
      },
      {
        id: 512,
        name: "Belmund's Bane",
        image: "/gen/image/5e6f/7a8b/BelmundsBane.png",
        baseType: "Slicing Knife",
        levelRequired: 72,
      },
    ],
    listed: [
      {
        itemId: "730",
        name: "Runeseeker's Call",
        variant: "Runic Fork",
        image: "/gen/image/1a2b/3c4d/RunicDiviner.png",
      },
      {
        itemId: "731",
        name: "Runeseeker's Call",
        variant: "Runemastered Runic Fork",
        image: "/gen/image/1a2b/3c4d/RunicDiviner.png",
      },
      {
        itemId: "512",
        name: "Belmund's Bane",
        variant: null,
        image: "/gen/image/5e6f/7a8b/BelmundsBane.png",
      },
    ],
  },
] as const)(
  "a stash type's overview answers every item poe.ninja lists with its name and image, each separately priced variant as an item of its own carrying its variant, and an item priced as one carrying none ($realm $type)",
  async ({ realm, type, served, listed }) => {
    const indexState: IndexState = {
      economyLeagues: [indexStateLeague(realm, "Covens")],
      oldEconomyLeagues: [],
      buildLeagues: [],
    };
    const [{ name }] = indexStateSchema.parse(indexState).economyLeagues;
    const scenario: PoeNinjaScenario = {
      [realm]: {
        indexState,
        economies: {},
        stash: {
          Covens: { [type]: { overview: stashOverview(realm, served) } },
        },
      },
    };
    const clock = fakeClock();
    const poeNinja = fakePoeNinjaFetch({ scenario, clock });
    const client = createPoeNinjaClient({ fetch: poeNinja.fetch, clock });

    const answer = await client.stashOverview({
      league: { realm, name },
      type,
      etag: null,
    });

    expect(answer).toEqual({
      kind: "fresh",
      value: expect.objectContaining({ items: listed }),
      etag: null,
    });
  },
);
