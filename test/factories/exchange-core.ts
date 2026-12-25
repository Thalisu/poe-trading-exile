import type {
  ExchangeCore,
  ExchangeItem,
  Realm,
} from "@/test/factories/poe-ninja";

export function exchangeItem(
  id: string,
  name: string,
  detailsId: string,
  category: string = "Currency",
): ExchangeItem {
  return {
    id,
    name,
    image: `/gen/image/${detailsId}.png`,
    category,
    detailsId,
  };
}

const coreItemsByRealm: Record<Realm, ExchangeItem[]> = {
  poe1: [
    exchangeItem("chaos", "Chaos Orb", "chaos-orb"),
    exchangeItem("divine", "Divine Orb", "divine-orb"),
  ],
  poe2: [
    exchangeItem("divine", "Divine Orb", "divine-orb"),
    exchangeItem("chaos", "Chaos Orb", "chaos-orb"),
    exchangeItem("exalted", "Exalted Orb", "exalted-orb"),
  ],
};

export function exchangeCore(realm: Realm): ExchangeCore {
  return realm === "poe1"
    ? {
        items: coreItemsByRealm.poe1,
        rates: { divine: 0.005354 },
        primary: "chaos",
        secondary: "divine",
      }
    : {
        items: coreItemsByRealm.poe2,
        rates: { chaos: 32.5, exalted: 410 },
        primary: "divine",
        secondary: "chaos",
      };
}
