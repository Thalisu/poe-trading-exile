import { z } from "zod";
import { connectReader } from "@/lib/store/league-reader";
import type { SiteReader } from "@/lib/store/stash-contract";

let reader: SiteReader | undefined;

/** The site's one League reader per server instance, opened on first use and never closed per request. */
export function siteReader(): SiteReader {
  reader ??= connectReader({
    databaseUrl: z.string().min(1).parse(process.env.DATABASE_URL),
  });
  return reader;
}
