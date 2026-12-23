import type { IsoDay } from "@/lib/economy/types";
import { detailsSchema } from "@/lib/poe-ninja/schemas";
import { leagueEconomy } from "@/test/factories/poe-ninja";

/** `day` as the client reads it from the history of an exchange item priced on that day alone. */
export function pricedDay(day: string): IsoDay {
  const { Currency } = leagueEconomy("poe1", ["Currency"], {
    firstDay: day,
    days: 1,
  });
  return detailsSchema.parse(Currency.details["divine-orb"]).pairs[0].points[0]
    .day;
}
