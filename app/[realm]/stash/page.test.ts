import { expect, test } from "vitest";
import { generateMetadata } from "./page";

test("the Stash page's document title names the page and its Realm", async () => {
  const titleFor = async (realm: string) => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ realm }),
      searchParams: Promise.resolve({}),
    });
    return metadata.title;
  };

  expect({
    poe1: await titleFor("poe1"),
    poe2: await titleFor("poe2"),
  }).toEqual({
    poe1: "Stash · PoE 1",
    poe2: "Stash · PoE 2",
  });
});
