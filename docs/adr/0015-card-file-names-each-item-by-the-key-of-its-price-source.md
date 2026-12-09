# The card reward file names each item by the key of the source that prices it

This amends ADR 0010.

Cards are now priced from the Currency Exchange API, which names items by metadata path (`Metadata/Items/DivinationCards/...`), while unique and gem rewards are priced from poe.ninja, which names them by its own ids (ADR 0013). The versioned card file therefore names each card by its metadata path, and each reward as one of two sources: `exchange` with a metadata path, or `stash` with a poe.ninja id, together with the stack size and the reward quantity. The poedb script still generates the file, since poedb shows each item's metadata path, and ambiguous rewards are still fixed by hand. Keeping poe.ninja ids with a separate mapping to metadata paths was rejected because poe.ninja's lines carry no metadata path, so the mapping would be a second hand-kept file that drifts from the first when a **League** adds cards.
