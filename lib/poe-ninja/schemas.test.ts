import { describe, expect, test } from "vitest";
import { overviewSchema } from "@/lib/poe-ninja/schemas";
import { typeEconomy, type ExchangeOverview } from "@/test/factories/poe-ninja";

const overviewWithFirstImage = (image: string): ExchangeOverview => {
  const { overview } = typeEconomy("poe1", "Fragment").Fragment;
  const [first, ...rest] = overview.items;
  return { ...overview, items: [{ ...first, image }, ...rest] };
};

const overviewWithFirstCoreImage = (image: string): ExchangeOverview => {
  const { overview } = typeEconomy("poe1", "Fragment").Fragment;
  const [first, ...rest] = overview.core.items;
  return {
    ...overview,
    core: { ...overview.core, items: [{ ...first, image }, ...rest] },
  };
};

describe("overviewSchema item image", () => {
  test("keeps a path on poe.ninja's host unchanged as the item's image", () => {
    const parsed = overviewSchema.safeParse(
      overviewWithFirstImage("/gen/image/chaos-orb.png"),
    );

    expect(parsed.success && parsed.data.items[0].image).toBe(
      "/gen/image/chaos-orb.png",
    );
  });

  test.each([
    {
      placement: "an item",
      build: overviewWithFirstImage,
      changedId: (overview: ExchangeOverview) => overview.items[0].id,
    },
    {
      placement: "a core item",
      build: overviewWithFirstCoreImage,
      changedId: (overview: ExchangeOverview) => overview.core.items[0].id,
    },
  ])(
    "keeps an https URL on assets.poe.ninja unchanged as $placement's image",
    ({ build, changedId }) => {
      const image =
        "https://assets.poe.ninja/poe2/items/stackablecurrency/currencyaddmodtorare.webp";
      const overview = build(image);

      const parsed = overviewSchema.safeParse(overview);

      expect(
        parsed.success &&
          parsed.data.items.find(({ itemId }) => itemId === changedId(overview))
            ?.image,
      ).toBe(image);
    },
  );

  test.each([
    ["a protocol-relative path", "//evil.example/x.png"],
    ["a path without a leading slash", "@evil.example/x.png"],
    ["a backslash path", "/\\evil.example/x.png"],
    ["an https URL on another host", "https://evil.example/x.png"],
    ["an http URL on poe.ninja's asset host", "http://assets.poe.ninja/x.png"],
  ])("rejects an item image that is %s", (_form, image) => {
    expect(
      overviewSchema.safeParse(overviewWithFirstImage(image)).success,
    ).toBe(false);
  });

  test.each([
    ["a protocol-relative path", "//evil.example/x.png"],
    ["a path without a leading slash", "@evil.example/x.png"],
    ["a backslash path", "/\\evil.example/x.png"],
    ["an https URL on another host", "https://evil.example/x.png"],
    ["an http URL on poe.ninja's asset host", "http://assets.poe.ninja/x.png"],
  ])("rejects a core item image that is %s", (_form, image) => {
    expect(
      overviewSchema.safeParse(overviewWithFirstCoreImage(image)).success,
    ).toBe(false);
  });
});
