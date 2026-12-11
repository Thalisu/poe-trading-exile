import type { Page, Request } from "@playwright/test";

/**
 * Whether `request` asks for data: any request to an `/api/` path, and any fetch, XHR or event stream to any origin, except
 * Next's own plumbing: `/_next/` assets and HMR, the `/__nextjs` dev endpoints, and React Server Component requests (the
 * `rsc` header or the `_rsc` parameter the App Router puts on navigations and prefetches). Images, scripts, styles and
 * fonts are never data, so artwork from the PoE CDN is not counted.
 */
function isDataRequest(request: Request): boolean {
  const url = new URL(request.url());
  if (url.pathname.startsWith("/api/")) return true;
  if (!["fetch", "xhr", "eventsource"].includes(request.resourceType()))
    return false;
  if (
    url.pathname.startsWith("/_next/") ||
    url.pathname.startsWith("/__nextjs")
  )
    return false;
  return (
    request.headers()["rsc"] === undefined && !url.searchParams.has("_rsc")
  );
}

/**
 * Records every data request `page` sends from now on, as "{method} {url}", in the order sent; see `isDataRequest` for
 * what counts. The list keeps filling while the page stays open, so read it after the window it is meant to cover.
 */
export function recordDataRequests(page: Page): readonly string[] {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (isDataRequest(request))
      sent.push(`${request.method()} ${request.url()}`);
  });
  return sent;
}
