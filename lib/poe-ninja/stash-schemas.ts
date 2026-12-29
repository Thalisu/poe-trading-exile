import { z } from "zod";
import { BASE_CURRENCY_ITEMS } from "@/lib/economy/conversion";
import type {
  IsoDay,
  ListingCount,
  Rate,
  Realm,
  StashItem,
  StashItemId,
  StashOverview,
  StashPoint,
  StashVariant,
} from "@/lib/economy/types";
import { imagePathSchema, itemIdSchema } from "@/lib/poe-ninja/schemas";

const CDN_ORIGIN = "https://web.poecdn.com";

const DAY_MS = 86_400_000;

const iconSchema = z
  .string()
  .startsWith(`${CDN_ORIGIN}/`, "not an image on the PoE CDN")
  .transform((url) => url.slice(CDN_ORIGIN.length))
  .pipe(imagePathSchema);

const lineSchema = z.object({
  id: z
    .number()
    .int()
    .transform((id) => String(id) as StashItemId),
  name: z.string(),
  icon: iconSchema.optional(),
  variant: z.string().optional(),
  links: z.number().int().optional(),
  baseType: z.string().optional(),
  levelRequired: z.number().int().optional(),
});

type Line = z.infer<typeof lineSchema>;

type LabelledLine = { readonly line: Line; readonly parts: readonly string[] };

function labelKey({ line, parts }: LabelledLine): string {
  return JSON.stringify([line.name, parts.join(", ")]);
}

/** Adds `part` to the lines that share a name and label but not the same `value`. */
function tellApart(
  lines: readonly LabelledLine[],
  value: (line: Line) => string | number | undefined,
  part: (line: Line) => string | undefined,
): readonly LabelledLine[] {
  const firstValues = new Map<string, string | number | undefined>();
  const differing = new Set<string>();
  for (const labelled of lines) {
    const key = labelKey(labelled);
    if (!firstValues.has(key)) firstValues.set(key, value(labelled.line));
    else if (firstValues.get(key) !== value(labelled.line)) differing.add(key);
  }
  return lines.map((labelled) => {
    const added = differing.has(labelKey(labelled))
      ? part(labelled.line)
      : undefined;
    return added === undefined
      ? labelled
      : { line: labelled.line, parts: [...labelled.parts, added] };
  });
}

function toStashItems(lines: readonly Line[]): readonly StashItem[] {
  const labelled = lines.map((line): LabelledLine => ({
    line,
    parts: [
      ...(line.variant ? [line.variant] : []),
      ...(line.links === undefined ? [] : [`${line.links} links`]),
    ],
  }));
  const byBaseType = tellApart(
    labelled,
    ({ baseType }) => baseType,
    ({ baseType }) => baseType,
  );
  const byLevel = tellApart(
    byBaseType,
    ({ levelRequired }) => levelRequired,
    ({ levelRequired }) =>
      levelRequired === undefined ? undefined : `level ${levelRequired}`,
  );
  return byLevel.map(({ line, parts }) => ({
    itemId: line.id,
    name: line.name,
    variant: parts.length === 0 ? null : (parts.join(", ") as StashVariant),
    image: line.icon ?? null,
  }));
}

export function stashOverviewSchema({
  realm,
}: {
  realm: Realm;
}): z.ZodType<StashOverview> {
  const lines = z.array(lineSchema);
  switch (realm) {
    case "poe1":
      return z.object({ lines }).transform(({ lines }): StashOverview => ({
        pricedIn: BASE_CURRENCY_ITEMS.chaos,
        items: toStashItems(lines),
      }));
    case "poe2":
      return z
        .object({
          core: z.object({ primary: itemIdSchema }).optional(),
          lines,
        })
        .transform(({ core, lines }, ctx): StashOverview => {
          if (core === undefined && lines.length > 0) {
            ctx.addIssue({
              code: "custom",
              path: ["core"],
              message: "missing, so the lines' currency is unknown",
            });
            return z.NEVER;
          }
          return {
            pricedIn: core?.primary ?? null,
            items: toStashItems(lines),
          };
        });
    default: {
      const _exhaustive: never = realm;
      return _exhaustive;
    }
  }
}

function daysBefore(day: IsoDay, days: number): IsoDay {
  return new Date(Date.parse(day) - days * DAY_MS)
    .toISOString()
    .slice(0, 10) as IsoDay;
}

/** Reads an item's history as one point per priced day; a day poe.ninja prices at 0 has no data and gets no point. */
export function stashHistorySchema({
  countedFrom,
}: {
  countedFrom: IsoDay;
}): z.ZodType<readonly StashPoint[]> {
  return z
    .array(
      z.object({
        count: z.number().int().nonnegative(),
        value: z.number().finite().nonnegative(),
        daysAgo: z.number().int().nonnegative(),
      }),
    )
    .transform((entries) =>
      entries
        .filter(({ value }) => value > 0)
        .map(({ count, value, daysAgo }): StashPoint => ({
          day: daysBefore(countedFrom, daysAgo),
          rate: value as Rate,
          listings: count as ListingCount,
        })),
    );
}
