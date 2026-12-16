import type { Page } from "@playwright/test";

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * Serves every item artwork `page` requests from the PoE CDN or from poe.ninja's asset host as a 1x1 PNG, so a flow never
 * depends on either host being reachable. An artwork that loaded reads `naturalWidth` 1.
 */
export async function servePoeCdnArtwork(page: Page): Promise<void> {
  for (const artwork of [
    "https://web.poecdn.com/gen/image/**",
    "https://assets.poe.ninja/**",
  ])
    await page.route(artwork, (route) =>
      route.fulfill({ contentType: "image/png", body: onePixelPng }),
    );
}
