import { z } from "zod";
import type { Etag } from "@/lib/poe-ninja/client";
import type {
  CorePair,
  DetailsId,
  HistoryPoint,
  ImagePath,
  IsoDay,
  ItemId,
  LeagueName,
  OverviewItem,
  PairHistory,
  Rate,
  Volume,
} from "@/lib/economy/types";

const indexStateLeagueSchema = z.object({
  name: z.string().transform((name) => name as LeagueName),
  isPrivate: z.boolean(),
});

export const indexStateSchema = z.object({
  economyLeagues: z.array(indexStateLeagueSchema),
  oldEconomyLeagues: z.array(indexStateLeagueSchema),
});

export type IndexState = z.infer<typeof indexStateSchema>;

export const itemIdSchema = z.string().transform((id) => id as ItemId);

export type Overview = {
  readonly corePair: CorePair;
  readonly items: readonly OverviewItem[];
};

const detailsIdSchema = z.string().transform((id) => id as DetailsId);

export const imagePathSchema = z
  .string()
  .refine(
    (image) =>
      /^\/(?![/\\])/.test(image) ||
      URL.parse(image)?.origin === "https://assets.poe.ninja",
    "not a path on the PoE CDN nor a URL on poe.ninja's asset host",
  )
  .transform((path) => path as ImagePath);

export const overviewSchema = z
  .object({
    core: z.object({
      primary: itemIdSchema,
      secondary: itemIdSchema,
      items: z.array(
        z.object({
          id: itemIdSchema,
          name: z.string(),
          detailsId: detailsIdSchema,
          image: imagePathSchema,
        }),
      ),
    }),
    lines: z.array(z.object({ id: itemIdSchema })),
    items: z.array(
      z.object({
        id: itemIdSchema,
        name: z.string(),
        detailsId: detailsIdSchema,
        image: imagePathSchema.optional(),
      }),
    ),
  })
  .transform(({ core, lines, items }, ctx): Overview => {
    const listed = new Map(items.map((item) => [item.id, item]));
    const fromLines: OverviewItem[] = [];
    for (const { id } of lines) {
      const item = listed.get(id);
      if (!item) {
        ctx.addIssue({
          code: "custom",
          message: `line ${id} has no items entry`,
        });
        return z.NEVER;
      }
      fromLines.push({
        itemId: item.id,
        detailsId: item.detailsId,
        name: item.name,
        image: item.image ?? null,
      });
    }
    return {
      corePair: { primary: core.primary, secondary: core.secondary },
      items: [
        ...fromLines,
        ...core.items
          .filter(({ id }) => !fromLines.some(({ itemId }) => itemId === id))
          .map(({ id, name, detailsId, image }) => ({
            itemId: id,
            detailsId,
            name,
            image,
          })),
      ],
    };
  });

const isoDaySchema = z.string().transform((timestamp, ctx): IsoDay => {
  const time = Date.parse(timestamp);
  if (Number.isNaN(time)) {
    ctx.addIssue({ code: "custom", message: "not a valid timestamp" });
    return z.NEVER;
  }
  return new Date(time).toISOString().slice(0, 10) as IsoDay;
});

const historyPointSchema = z
  .object({
    timestamp: isoDaySchema,
    rate: z.number().finite().positive(),
    volumePrimaryValue: z.number().finite().nonnegative(),
  })
  .transform(({ timestamp, rate, volumePrimaryValue }): HistoryPoint => ({
    day: timestamp,
    rate: rate as Rate,
    volume: volumePrimaryValue as Volume,
  }));

export type ItemDetails = { readonly pairs: readonly PairHistory[] };

export const detailsSchema = z
  .object({
    pairs: z.array(
      z.object({ id: itemIdSchema, history: z.array(historyPointSchema) }),
    ),
  })
  .transform(({ pairs }): ItemDetails => ({
    pairs: pairs.map(({ id, history }) => ({ pair: id, points: history })),
  }));

export const etagSchema = z
  .string()
  .min(1)
  .transform((etag) => etag as Etag);
