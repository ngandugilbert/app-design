---
name: lists-dashboards
description: Home dashboards, feeds, list and card patterns, stats, charts and detail screens. Load when designing a Home/overview screen, a feed, a catalog, or any data-heavy view.
---
# Lists, cards & dashboards

## Dashboard (Home) recipe
1. Greeting or context line (`bar "Hi, Alex" large` or `cap` + `h1`).
2. **Hero**: the one number/status that matters today, a gradient or tinted card.
3. Quick actions (2-4 `iconbtn`/chips in a row) if the app has frequent tasks.
4. 1-2 content sections (`section "Upcoming" "See all"`) with 3-5 items each.
```
card grad=primary,accent c=white g10
  cap c=white/80 : Balance
  h1 c=white : $4,280.50
  row g8
    btn "Send" sm bg=white c=primary icon=arrow-up-right
    btn "Request" sm bg=white/20 c=white icon=arrow-down-left
```

## Stats
- Big value + small label + delta: `h2 : 8,432` / `cap : steps` / `cap c=success : +12%`.
- Use `grid cols=2 g12` of small cards for 2-4 stats; don't exceed 4.
- Charts: `chart bars=…  labels=M,T,W,T,F,S,S sel=6` for categories/time; `chart line=…`
  for trends. Always title the chart and highlight the current period.

## Lists
- `list` + `item` for uniform rows (settings, transactions, contacts):
  `item "Spotify" "Subscription · Today" icon=music trail="-$9.99"`.
- Leading visual: `icon=` (tinted square) for categories, `avatar=` for people, `img=` for
  products/places.
- Trailing: `chevron` (navigates), `toggle`, or a short value. One trailing thing only.
- Group by date with `section` headers ("Today", "Yesterday").

## Cards & grids
- Media cards for browsing (places, products, recipes):
```
def PlaceCard title meta seed
  col g8 w220
    img src=pic:$seed h140 r16
    text sb : $title
    cap : $meta
scroll x
  PlaceCard "Lisbon" "3 nights · $420" "lisbon"
  PlaceCard "Kyoto" "5 nights · $910" "kyoto"
```
- Horizontal `scroll x` carousels for "featured"; vertical lists/grids for "all".
- `grid cols=2` for catalogs; keep image aspect ratios equal.

## Detail screen
Hero image or header → title + key facts row → description → specs/list → sticky-feeling
primary action at the end (`btn "Book now" full lg`). Back button in `bar`.
