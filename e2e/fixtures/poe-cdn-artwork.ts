import type { Page } from "@playwright/test";

const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/**
 * Serves every item artwork `page` requests from the PoE CDN as a 1x1 PNG, so a flow never depends on the CDN being
 * reachable. An artwork that loaded reads `naturalWidth` 1.
 */
export async function servePoeCdnArtwork(page: Page): Promise<void> {
  await page.route("https://web.poecdn.com/gen/image/**", (route) =>
    route.fulfill({ contentType: "image/png", body: onePixelPng }),
  );
}
