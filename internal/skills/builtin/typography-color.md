---
name: typography-color
description: Choosing palettes and font pairings, type hierarchy, contrast and dark mode. Load when setting or changing the theme, or when a design feels flat, noisy or hard to read.
---
# Typography & color

## Picking a theme from a brief
| App mood | Palette idea (primary / accent) | Fonts (heading / body) |
|---|---|---|
| Finance, trust | deep blue #2563EB / green #10B981 | Manrope / Manrope |
| Health, calm | teal #0D9488 / soft coral #FB7185 | DM Sans / DM Sans |
| Fitness, energy | orange #F97316 / violet #7C3AED | Outfit / Outfit |
| Food, warm | tomato #E4572E / saffron #F2A541 | Fraunces / DM Sans |
| Luxury, editorial | near-black #111827 / gold #B08D57 | Playfair Display / Inter |
| Kids, playful | violet #8B5CF6 / sun #FACC15 | Nunito / Nunito |
| Tech, crypto | electric #6366F1 / cyan #22D3EE, `dark` | Space Grotesk / Inter |
| Productivity, neutral | indigo #5B5BF0 / amber #F59E0B | Inter / Inter |

```
theme
  primary #0D9488
  accent #FB7185
  font DM Sans
  heading DM Sans
  radius 16
```

## Using color (60-30-10)
- ~60% neutrals (`bg`, `surface`), ~30% text/structure, ~10% `primary`/`accent`.
- `primary` = actions and selection. Don't paint large decorative areas with it except
  one hero card (`grad=primary,accent`).
- Tints for icon backgrounds and chips: `bg=primary/12 c=primary`.
- Semantic colors only for meaning: `success`, `warning`, `danger`.
- Never put `muted` text on a tinted/colored background: use `c=white/80` on dark/colored.

## Contrast
- Body text on its background ≥ 4.5:1; large text (≥ 22px bold) ≥ 3:1.
- White text on light primaries (yellow, lime, light cyan) fails, darken primary or use
  `c=text` on it.
- After changing colors, call `view_screen` and check every button and chip.

## Type hierarchy
| Role | UIL | Notes |
|---|---|---|
| Screen title | `bar "..." large` or `h1` | one per screen |
| Section | `section "..."` / `h3` | |
| Card title | `h3` or `text sb` | |
| Body | `text` (15) | max ~60 chars per line |
| Secondary | `cap` (12.5, muted) | metadata, timestamps |
| Numbers | `h1`/`h2` + `cap` label | big number, small label |
- At most 3 sizes and 2 weights per screen. Use weight and color before size.
- `up ls=1` small caps labels are great for section eyebrows: `cap up b : This week`.

## Dark mode
- Add `dark` to `theme`; surfaces get lighter as they elevate (bg < surface < raised).
- Desaturate very bright primaries slightly; avoid pure black text-on-white inverted look.
- Shadows barely show in dark: separate with `surface` vs `bg` instead.
