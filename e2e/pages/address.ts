import { expect } from "@playwright/test";
import { type Page } from "@playwright/test";
import { type Realm } from "@/lib/economy/types";

/**
 * Asserts the address is `realm`'s Exchange page, `/{realm}`, and its query carries no realm parameter; `after` names the
 * step that led here, for the failure message. Reads the address once, so it follows a settle point on that step's change.
 */
export function expectAddressOnExchangePage(
  page: Page,
  realm: Realm,
  after: string,
): void {
  const address = new URL(page.url());
  expect(
    address.pathname,
    `the address stays on ${realm}'s Exchange page after ${after}`,
  ).toBe(`/${realm}`);
  expect(
    address.searchParams.has("realm"),
    `the address carries no realm parameter after ${after}`,
  ).toBe(false);
}
