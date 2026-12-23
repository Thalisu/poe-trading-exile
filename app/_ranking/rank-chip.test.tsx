import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { RankChip } from "@/app/_ranking/rank-chip";
import type { LeagueName } from "@/lib/economy/types";
import { indexStateSchema } from "@/lib/poe-ninja/schemas";
import { indexStateLeague } from "@/test/factories/poe-ninja";

const leagueNamed = (name: string): LeagueName =>
  indexStateSchema.parse({
    economyLeagues: [indexStateLeague("poe2", name)],
    oldEconomyLeagues: [],
  }).economyLeagues[0].name;

test("a chip for a League without Exalted Orb history reads unranked and names the missing history", () => {
  render(
    <RankChip
      market="exchange"
      chip={{ kind: "base-unsynced", league: leagueNamed("Dawn of the Hunt") }}
      reach={undefined}
      base="exalted"
    />,
  );

  const chip = screen.getByTitle(
    "Exalted Orb history not synced for Dawn of the Hunt yet.",
  );
  expect(chip.textContent).toBe("–");
});
