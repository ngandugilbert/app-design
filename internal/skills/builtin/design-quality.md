---
name: design-quality
description: The quality bar for every design - how to avoid generic, machine-made looks (AI slop), make deliberate choices for type, color, layout and copy, and score a screen before calling it done. Load for every new app, new screen, redesign, polish or review.
---

# Design quality: no generic designs

A design is finished when it looks like a person with taste made it for this product, not
like a template. App Design flags the obvious tells as `design:` issues, but passing the
checker is the floor, not the goal.

## Decide before drawing
- Name the product's personality in three words (e.g. "calm, clinical, precise" or "loud,
  playful, street") and let every choice below follow from it.
- Pick ONE signature move the user will remember: a bold display face, an unusual accent,
  big photography, a dense data layout, an editorial grid. One, executed well. Everything
  else stays quiet so it can stand out.

## Typography
- Choose fonts for the personality, not by habit. Inter alone is the default of every
  generated app: pair it with a display `heading` that has character (Fraunces, Sora,
  Space Grotesk, Playfair Display, DM Serif Display, Bricolage Grotesque, Instrument Serif),
  or replace it with a body face that fits (DM Sans, Manrope, Plus Jakarta Sans, Outfit).
- Build a clear scale with real contrast: one large headline (s32-s56), section titles, body,
  captions. If two levels look almost the same size, merge them or push them apart.
- Body text 15-17px on phones, 14-16 on web/desktop; never below 12. Captions are `cap`.

## Color
- One brand color doing real work, one accent used rarely, neutrals for everything else.
  Color should mean something (action, state, brand), not decorate every surface.
- Never the violet-to-blue gradient. If a gradient fits the brand, keep it inside one hue
  family and use it once (a hero, a single card), not on every heading and button.
- Text on a colored surface uses `onPrimary` or `white`/`white/80`, never `muted` gray.
- Tint neutrals toward the brand (warm grays for warm brands) instead of flat default gray.
- Dark themes: not pure black, not neon on everything; lower saturation for large areas.

## Layout and rhythm
- One level of containers: no `card` inside a `card`. Group with spacing, a divider or a
  `section` instead.
- Vary the rhythm. Not every section is a centered heading over a grid of three equal cards.
  Mix a full-bleed band, an asymmetric two-column row, a list, a single big statement.
- Do not put a rounded icon tile above every heading. Icons support labels; they rarely
  deserve their own colored box. Let some items lead with a photo, a number or the text.
- Spacing on a scale (4, 8, 12, 16, 24, 32, 48, 64). Related things close, groups far apart.
  More whitespace between sections than inside them.
- Left-align reading text; center only short, isolated statements.

## Effects
- Shadows soft and few (`sh` for raised cards, `sh3` for overlays only).
- Glass (`bblur=`) only over imagery, and only once per screen. Glow once at most.
- Every effect needs a reason the user would notice. If removing it changes nothing, remove it.

## Copy
- Write real, specific content: real names, prices, dates, numbers that fit the product.
  No lorem ipsum, no "Item 1".
- No marketing filler: "unlock the power", "revolutionize", "seamless", "next level",
  "elevate your", "cutting-edge". Say what the product does for this user, concretely.
- Buttons say what happens ("Book table", "Send invoice"), not "Submit" or "Click here".
- No emoji as icons; use `icon=` with a lucide icon. No long dashes.

## Score before you finish
View each screen you made or changed (`view_screen`) and score it 1-5 on each:

| dimension | 5 means |
|---|---|
| hierarchy | the eye lands on the most important thing first; one clear primary action |
| rhythm | consistent spacing scale, aligned edges, varied section structure |
| typography | intentional pairing, a scale with real contrast, comfortable reading sizes |
| color | purposeful brand color, readable contrast everywhere, no default look |
| character | someone could name this product from the screenshot; no template tells |
| platform fit | follows iOS / Android / web / desktop conventions; works at every width |

Anything below 4 gets fixed now, then viewed again. Report the result in one line per screen,
for example `Home 4.5 (hierarchy 5, rhythm 4, type 5, color 4, character 5, platform 4)`.
