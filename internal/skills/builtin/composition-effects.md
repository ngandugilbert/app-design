---
name: composition-effects
description: Expressive layouts - tilted/rotated elements, overlapping layers, clipped photo shapes, fading masks, stripe/dot patterns, glass and glows. Load when reproducing a mockup or reference with non-rectangular or layered visuals, or when asked for a bolder, editorial or playful look.
---
# Composition & effects

UIL can do much more than rows and columns. When a reference has tilts, overlaps, slanted
frames or decorative patterns, **reproduce them, never flatten them**.

## Layering
Use a `stack` with a fixed height; place layers with `abs top= left= right= bottom=`.
Later children paint on top. Push things off-canvas (`left=-20`) for bleed.
```
stack h340
  col abs top=24 left=-20 right=-20 h260 pattern=diagonal pc=accent/45 ps=14 fade=bottom:60 rot=-6
  img src=pic:lisbon w170 h230 clip=slant:10 rot=-7 abs top=40 left=0 sh3
  img src=pic:coast w170 h230 clip=slant-r:10 rot=6 abs top=70 right=0 sh3
  chip "New" on abs top=20 left=130 rot=-4
```
Inside rows/cols, overlap with negative margins: `avatar … ml-24 ring=surface rw=3`.

## Transforms
- Tilts read as playful/editorial at ±3-8°. Pair opposite angles for balance.
- `rot=` rotates around the center; set `origin=bottom-left` for hinged effects.
- `skew=` for dynamic banners; `scale=` for emphasis or depth (`scale=0.92 o70` behind).

## Shapes (`clip=`)
| Shape | Use |
|---|---|
| `slant`, `slant-r` | editorial photo frames, hero images |
| `wedge-b`, `wedge-t` | section headers that cut into the next section |
| `parallelogram` | badges, banners, sporty styles |
| `circle`, `hex`, `diamond`, `blob` | avatars, stickers, product spots |
| `arch` | doorway/hero images, wellness and fashion |
| `ticket` | coupons, boarding passes |
| `poly:…` | anything else: `clip="poly:0 0,100 0,100 80,0 100"` |
Clipping removes shadows outside the shape, put `sh3` on a wrapper if you need one.

## Masks & patterns
- `fade=bottom:50` fades the last 50% to transparent, perfect for decorative stripes,
  images under text, or scroll hints.
- `pattern=diagonal|stripes|dots|grid|checks pc=<color> ps=<px>` over any `bg`/`grad`.
  Keep pattern colors low-contrast (`/30`-`/45` alpha) so content stays readable.

## Depth & light
- Glass: `bg=white/25 bblur=16` over a photo or gradient (needs something behind it).
- Glow on the primary CTA: `btn "Start" glow=primary`.
- Rings to separate overlapping avatars/photos: `ring=surface rw=3`.
- Gradient text for one headline max: `h1 tgrad=primary,accent`.

## Restraint
One expressive move per screen (a tilted hero, or a patterned header) beats five. Keep the
rest of the screen calm and aligned so the effect reads as intentional. Check with
`view_screen`, tilted and clipped elements often need extra top/bottom space.
