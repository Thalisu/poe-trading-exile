import { variantOf, type AnyRow } from "./market";

/** The item's variant beside its name, so two prices of one name read apart; nothing for an item priced as one. */
export function VariantTag({ item }: { item: AnyRow["item"] }) {
  const variant = variantOf(item);
  return variant === null ? null : (
    <span className="tag tag-variant">{variant}</span>
  );
}
