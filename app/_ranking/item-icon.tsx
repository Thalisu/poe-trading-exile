import Image from "next/image";
import type { CSSProperties } from "react";
import type { ImagePath } from "@/lib/economy/types";
import "./item-icon.css";

// poe.ninja lists PoE 1 artwork as a path on the official PoE CDN (the same path on poe.ninja's own host answers 404)
// and PoE 2 artwork as an absolute URL on assets.poe.ninja, which `new URL` keeps as is.
const POE_CDN_HOST = "https://web.poecdn.com";

/**
 * The item's artwork, served by the PoE CDN. An item stored before the store kept images has none until its next overview,
 * so it wears its monogram on a tile whose hue is fixed by its name: the same item wears the same tile in every table and League.
 */
export function ItemIcon(props: { name: string; image: ImagePath | null }) {
  const { name, image } = props;
  if (image !== null) {
    return (
      <Image
        className="item-icon item-icon-art"
        src={new URL(image, POE_CDN_HOST).href}
        alt={`${name} icon`}
        width={32}
        height={32}
        unoptimized
      />
    );
  }
  const words = name.split(/\s+/).filter((word) => /^[A-Za-z0-9]/.test(word));
  const monogram = (
    words.length > 1
      ? `${words[0]?.[0] ?? ""}${words.at(-1)?.[0] ?? ""}`
      : name.slice(0, 2)
  ).toUpperCase();
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (
    <span
      className="item-icon"
      role="img"
      aria-label={`${name} icon`}
      style={{ "--icon-hue": hash % 360 } as CSSProperties}
    >
      {monogram}
    </span>
  );
}
