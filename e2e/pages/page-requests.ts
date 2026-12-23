import { expect, type Page, type Request } from "@playwright/test";

/**
 * Whether `request` asks for a page the way the App Router does, on a navigation or a prefetch: a React Server Component
 * request, told by its `rsc` header or its `_rsc` parameter. A document load, such as `page.goto`, is not one.
 */
export function isPageRequest(request: Request): boolean {
  return (
    request.headers()["rsc"] !== undefined ||
    new URL(request.url()).searchParams.has("_rsc")
  );
}

/** A page's requests stopped at the network, as `holdPageRequest` returns them. */
export type HeldPageRequest = {
  /** Waits until the App Router has asked for the page and is left without an answer. */
  readonly untilAsked: () => Promise<void>;
  /** Lets every request held so far, and any later one, through to the server. */
  readonly release: () => void;
  /** Waits until every request held so far has its whole answer; it needs `release` first. */
  readonly untilAnswered: () => Promise<void>;
};

/**
 * Holds every App Router request for the page at `pathname`, whatever its query, until `release`: a slow connection the
 * flow controls, for reading what the screen shows while that page is on its way. Requests for other pages and document
 * loads go through. Call it before the step that asks for the page; a prefetch sent earlier has already been answered.
 */
export async function holdPageRequest(
  page: Page,
  pathname: string,
): Promise<HeldPageRequest> {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held: Request[] = [];
  await page.route(
    (url) => url.pathname === pathname,
    async (route) => {
      if (isPageRequest(route.request())) {
        held.push(route.request());
        await released;
      }
      await route.fallback();
    },
  );
  return {
    untilAsked: () =>
      expect
        .poll(() => held.length, {
          message: `the App Router asks for ${pathname}`,
        })
        .toBeGreaterThan(0),
    release,
    untilAnswered: async () => {
      for (const request of held) {
        const response = await request.response();
        expect(
          response,
          `${pathname} is answered once released`,
        ).not.toBeNull();
        await response?.finished();
      }
    },
  };
}
