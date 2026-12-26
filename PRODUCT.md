# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Path of Exile players (PoE 1 and PoE 2) who trade, arriving on a public site. They already know the game's economy; the domain terms the site introduces (Day 0, League day, Window, Change, Index, Volume floor) are its own and must be readable by a first-time visitor without a tutorial. Typical setting: a desktop browser on a second monitor or an alt-tab away from the running game, read in quick glances between actions.

Three jobs, all primary:

- **Early-league buys:** at the start of a new league, see what rose fastest by League day N in past leagues, to decide what to buy or farm now.
- **Live flipping:** during the current league, see what is rising or falling right now, to buy low and sell high.
- **Post-league study:** compare finished leagues over the same Window to learn recurring patterns, without time pressure.

## Product Purpose

Trading Exile ranks which items gained or lost value since a league began, and lines up the same Window across leagues so their curves are comparable. Success is a player answering "what moves early, and is it moving the same way this league?" in seconds, from data they could not get from current-price tools.

## Positioning

Every league is measured from its own Day 0 (the first day of its Core pair's history), so "League day 3" means the same moment in every league, current or ended. The site keeps its own copy of league history, so PoE 2 leagues stay comparable after poe.ninja stops serving them. Current-price trackers show today and a 7-day sparkline; Trading Exile shows the shape of a whole league from its first day.

## Operating Context

- Data comes from poe.ninja's economy API (overview for item discovery, details for per-item daily history); see `docs/adr/0001`.
- History is persisted in our own Supabase Postgres store; ended leagues are frozen, the current league refreshes on each scheduled sync run, every 8 hours; see `docs/adr/0002` and `docs/adr/0012`.
- A single serial sync worker, a GitHub Actions job scheduled every 8 hours, fetches about one request per second, so leagues can be partially synced; the screen reads only the store and shows sync progress for leagues still filling; see `docs/adr/0003`.
- The site runs on Vercel and only reads the store; the store is Supabase Postgres; the worker runs on GitHub Actions; see `docs/adr/0004`.

## Capabilities and Constraints

- Domain vocabulary is fixed in `CONTEXT.md` (Realm, League, Core pair, Day 0, League day, Item history, Base currency, Pivot currency, Window, Change, Index, Volume floor) and its "avoid" terms stay out of the UI.
- Rankings list every item of a league by Change over one Window, split into risers and fallers; items under the Volume floor are hidden by default and shown on demand.
- Rates are shown in a user-chosen Base currency (divine, chaos or exalted), converted through the Pivot currency with same-day rates.
- Days before an item's first data point are "no data", never zero change.
- UI copy is English only.
- Desktop-first; dense tables and charts are acceptable. Mobile support is not a stated requirement (undecided).
- Open: data attribution to poe.ninja and a non-affiliation notice for Grinding Gear Games are expected on a public fan site; wording and placement are undecided.

## Brand Commitments

Name: **Trading Exile** (final). No logo, voice guide or other brand assets exist yet.

## Evidence on Hand

No testimonials, users, usage numbers or press exist. The only real content is the poe.ninja-derived league data itself. Do not fabricate social proof, user counts, or accuracy claims.

## Product Principles

1. **One clock for every league.** League day from Day 0 is the axis of every comparison; never mix in calendar dates or per-item starts.
2. **Glanceable beside the game.** The answer must be legible in a few seconds on a second monitor; depth is available but never required.
3. **Honest data.** Missing days, partial syncs and low-volume items are shown as what they are, never smoothed into numbers that look real.
4. **Self-explaining terms.** A visitor who has never seen the site must understand Change, Index and Window from the interface itself.
