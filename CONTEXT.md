# Trading Exile

A public site for Path of Exile trading that ranks which items gained or lost value since a league started, and compares the same window across leagues.

## Language

**Realm**:
The game an economy belongs to, either PoE 1 or PoE 2.
_Avoid_: game, version

**League**:
A time-boxed game economy within one **Realm**, with its own prices and its own start.
_Avoid_: season

**Core pair**:
The league's main exchange pair as poe.ninja names it (primary and secondary currency), used as the reference for when the league's economy began.

**Day 0**:
The first day that appears in the history of a league's **Core pair**; the start of the league for every item in it.
_Avoid_: launch date, item start

**League day**:
The number of days elapsed since **Day 0** of a league, the axis on which leagues are compared.
_Avoid_: date, day N of the item

**Item history**:
The daily rate of one item against one currency in one league.

**Base currency**:
The currency (divine, chaos or exalted) every rate is expressed in for display and ranking, chosen by the user.
_Avoid_: reference currency, quote

**Pivot currency**:
The league's primary currency (chaos in PoE 1, divine in PoE 2), through which every rate is converted to the **Base currency** using same-day rates.
_Avoid_: direct pair

**Window**:
The span of **League days** from **Day 0** to a chosen **League day** N.
_Avoid_: period, range

**Change**:
The percent difference between an item's rate on **League day** N and its rate on its first data point inside the **Window**, in the chosen base currency.
_Avoid_: inflation, profit, trend

**Index**:
An item's rate divided by its rate on its first data point inside the **Window**, times 100, so leagues with different price scales line up on one chart.
_Avoid_: normalized price

**Volume floor**:
The minimum average traded volume inside the **Window** below which an **Exchange item** is hidden from the ranking by default.

**Exchange item**:
An item traded through the in-game currency exchange (currency, fragments, divination cards and the like), priced by poe.ninja from exchange trades with a traded volume.
_Avoid_: currency item

**Stash item**:
An item priced by poe.ninja from public stash listings (unique equipment, tablets and the like), with a listing count instead of a traded volume.
_Avoid_: unique, equipment

**Listing floor**:
The minimum average listing count inside the **Window** below which a **Stash item** is hidden from the ranking by default; the **Stash item** counterpart of the **Volume floor**.
_Avoid_: volume floor (for stash items)

**Full set**:
As many copies of one divination card as its stack size, the amount turned in for the card's reward.
_Avoid_: stack (for the turn-in amount)

**Card profit**:
A divination card's reward rate times the reward quantity, minus the cost of its **Full set**, on the latest known prices of the current **League**, in the **Base currency**. A card whose own price or whose reward's price is more than 24 hours old has no **Card profit**: it shows "no data".
_Avoid_: card margin, flip, daily profit

## Relationships

- A **Realm** has many **Leagues**
- A **League** has exactly one **Core pair** and exactly one **Day 0**
- An **Item history** belongs to exactly one **League**; it may begin after **Day 0**, and its days before the first data point are "no data", never zero change

- A ranking lists every item of a **League** by **Change** over one **Window**, split into risers and fallers, minus items under the **Volume floor** unless shown on demand

## Example dialogue

> **Dev:** "Orb of Alchemy against divine only starts on the 15th in Covens. Is that its **Day 0**?"
> **Domain expert:** "No. **Day 0** is the league's, taken from the **Core pair**. Alchemy simply has no data on **League days** 0 and 1, and its chart starts on **League day** 2."

## Flagged ambiguities

- "start of the league" could mean each item's first data point or the league's. Resolved: always the league's **Day 0**.
