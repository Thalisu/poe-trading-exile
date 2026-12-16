import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { ItemIcon } from "@/app/_ranking/item-icon";
import type { ImagePath } from "@/lib/economy/types";
import { overviewSchema } from "@/lib/poe-ninja/schemas";
import { typeEconomy } from "@/test/factories/poe-ninja";

afterEach(cleanup);

const imagePathOf = (path: string): ImagePath => {
  const { overview } = typeEconomy("poe1", "Fragment").Fragment;
  const [first, ...rest] = overview.items;
  const { image } = overviewSchema.parse({
    ...overview,
    items: [{ ...first, image: path }, ...rest],
  }).items[0];
  if (image === null) throw new Error(`${path} parsed without an image`);
  return image;
};

test("an item with an image path shows its artwork from the PoE CDN instead of the monogram", () => {
  render(
    <ItemIcon
      name="Chaos Orb"
      image={imagePathOf("/gen/image/chaos-orb.png")}
    />,
  );

  const icon = screen.getByRole("img", { name: "Chaos Orb icon" });
  expect(new URL(icon.getAttribute("src") ?? "", "http://localhost").href).toBe(
    "https://web.poecdn.com/gen/image/chaos-orb.png",
  );
  expect(screen.queryByText("CO")).toBeNull();
});

test("an item whose image poe.ninja lists on assets.poe.ninja shows its artwork from that exact URL instead of the monogram", () => {
  const assetUrl =
    "https://assets.poe.ninja/poe2/items/stackablecurrency/currencyaddmodtorare.webp";
  render(<ItemIcon name="Exalted Orb" image={imagePathOf(assetUrl)} />);

  const icon = screen.getByRole("img", { name: "Exalted Orb icon" });
  expect(new URL(icon.getAttribute("src") ?? "", "http://localhost").href).toBe(
    assetUrl,
  );
  expect(screen.queryByText("EO")).toBeNull();
});

test("an item stored before the store kept images still shows its monogram tile", () => {
  const { container } = render(<ItemIcon name="Chaos Orb" image={null} />);

  const icon = within(container).getByRole("img", { name: "Chaos Orb icon" });
  expect(icon.textContent).toBe("CO");
  expect(container.querySelector("img")).toBeNull();
});
