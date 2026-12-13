---
name: mobile-layout
description: Layout, spacing, hierarchy and touch-target rules for mobile screens. Load when composing or fixing any screen layout, especially when something looks cramped, unbalanced or cluttered.
---
# Mobile layout

## Spacing system (multiples of 4)
| Use | Value |
|---|---|
| Screen side margins | `p16` on the main `col` (20 for airy, editorial apps) |
| Between sections | `g24` (or `g20`) |
| Inside a section / card | `g12`, card padding `p16` |
| Tight groups (label + value, icon + text) | `g4`-`g8` |
Pick one rhythm per app and keep it. Mixed spacing is the #1 cause of "looks off".

## Structure of a screen
```
screen Home
  bar "Title" large act=bell        // pinned top
  col p16 g24                       // scrolling content: margins + section gap
    section "Today"
      // hero card
    section "Recent" "See all"
      // list of 3-5 items
  tabs sel=0                        // pinned bottom (3-5 tabs)
```
- Content order = priority order. The most important thing sits in the top third.
- One hero element per screen (a card, image or big number), not three.
- Group related things in a `card` or `list`; separate groups with whitespace, not lines.

## Touch & reach
- Minimum tap target 44×44 (iOS) / 48×48 (Android): `btn` (48), `iconbtn` (40 + padding),
  `item` rows (56). Never place two small targets closer than 8px.
- Primary action at the bottom within thumb reach: `btn "Continue" full lg` as the last
  element, or a `fab` on Android.
- Destructive actions are never the default/primary button.

## Alignment
- Left-align text in content areas; center only short hero text and empty states.
- Align edges: text inside cards should line up with text outside (same `p16`).
- In rows, use `ac` (cross-axis center) and `jb` to push trailing items right.

## Density
- Lists: 3-6 visible items before scrolling is right for a first screen.
- Max ~2 lines of body text per list item; truncate the rest.
- Avoid more than 3 font sizes on one screen.

## Common fixes
| Symptom | Fix |
|---|---|
| Cramped | raise `g` between sections to 24, card `p16` → `p20` |
| Floating, disconnected | reduce gaps inside groups, wrap in `card` |
| Busy | remove borders/dividers, rely on spacing; fewer accent colors |
| Bottom content hidden by tabs | it's fine, content scrolls; keep the key CTA above the fold |
