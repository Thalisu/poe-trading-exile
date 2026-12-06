# Trading Exile

Trading Exile is a public site for Path of Exile traders (PoE 1 and PoE 2). It ranks which items gained or lost the most value since a league began, and lines up the same stretch of days across leagues so you can see whether a move repeats.

Current-price trackers show today and the last seven days. Trading Exile shows the shape of a whole league from its first day, so it can answer "what moves early, and is it moving the same way this league?"

## What it does

- **Ranks items by Change.** Pick a realm, an item type and a League day N. Every item of that type is ranked by its percent change from Day 0 to day N, split into two tables: Risers and Fallers.
- **Compares leagues on one clock.** Every league is measured from its own Day 0 (the first day of its core exchange pair's history), so "League day 3" means the same moment in every league, current or ended. Select several leagues and each row shows the item's rank in the others.
- **Overlays an item across leagues.** Click a row to open a side panel that charts the item in every selected league by League day, as an Index (rescaled so leagues with different price levels line up) or as the real rate, with a verdict such as "Rose in 3 of 4 leagues".
- **Prices in your currency.** Rates and changes are shown in divine, chaos or exalted, converted through the league's primary currency with same-day rates.
- **Hides thin markets.** Items under a volume floor are hidden by default and can be shown on demand.
- **Keeps old leagues.** League history is copied into the site's own store, so PoE 2 leagues stay comparable after poe.ninja stops serving them.
- **Shows missing data honestly.** Days before an item's first data point are "no data", never zero change; leagues still syncing show their progress; a league younger than day N is capped and marked.

## How it works

- Data comes from poe.ninja's economy API.
- A single serial sync worker, a GitHub Actions job scheduled every 4 hours, copies every economy league into a Supabase Postgres store at about one request per second. Ended leagues are frozen; the current league refreshes on each scheduled run.
- The Next.js site runs on Vercel (cuz free) and only reads the store; it never calls poe.ninja.

The domain terms (Realm, League, Day 0, League day, Window, Change, Index, Volume floor, …) are defined in [CONTEXT.md](CONTEXT.md). Product intent and principles are in [PRODUCT.md](PRODUCT.md).

## Setup

Local development and the one-time repository setup are in [SETUP.md](SETUP.md).
