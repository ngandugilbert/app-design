---
name: web-layout
description: Page structure, section patterns and spacing for websites (device=web): landing pages, marketing sites, pricing, blogs, settings and account pages. Load when designing or fixing any website screen.
---
# Website layout

## Page skeleton
```
screen Home
  nav "Brand" logo=sparkles
    link "Product" on
    link "Pricing" to=Pricing
    link "Blog"
    btn "Sign in" ghost sm
    btn "Get started" sm
  col                                   // full-bleed band (backgrounds go here)
    page g24 py48 lg:py96               // content: max 1200px, side padding per width
      ...
  footer "© 2026 Brand. All rights reserved."
    col g8
      h3 : Product
      text c=muted : Features
      text c=muted : Pricing
    col g8
      h3 : Company
      text c=muted : About
```
- One `nav` per screen; mark the current page's `link` with `on`. Keep 3-6 links, 1-2 buttons.
- Wrap content in `page`. Full-bleed color bands: `col bg=surface` (or `grad=`) around a `page`.
- Section rhythm: `py48` on mobile, `lg:py96` on desktop; `g48 lg:g64` between blocks.

## Hero
```
page py48 lg:py96
  col md:row g32 lg:g64 ac
    col md:f g16 as
      chip "New: team spaces" icon=sparkles
      h1 s36 md:s48 lg:s60 : Plan, write and ship together
      text s17 lg:s19 c=muted maxw=560 : One calm workspace for docs, tasks and roadmaps.
      col sm:row g12 wf
        btn "Start free" lg
        btn "Book a demo" lg outline
    img src=pic:product h260 lg:h420 r16 sh3 md:f
```
Centered variant: `col g16 ac tc maxw=760 mxa`. Headline 6-10 words, one primary action.

## Common sections
- **Logos**: `row g32 jc wrap o60` of `text b s18` or `img w100 h32`.
- **Features**: `grid cols=1 md:cols=2 lg:cols=3 g16` of `card g8 p20` (icon, h3, text c=muted).
- **Alternating feature rows**: `col md:row g32 ac`, swap order on even rows with an `img` first.
- **Stats**: `grid cols=2 lg:cols=4 g16` of `col g4` (`h2 s36`, `cap`).
- **Testimonials**: `grid cols=1 md:cols=3 g16` of cards with `rating`, quote, `avatar` + name.
- **Pricing**: `grid cols=1 md:cols=3 g16 as`, the recommended plan `card ring=primary rw=2` with a `badge`.
- **FAQ**: `col maxw=760 mxa g8` of `card` rows (`row jb` question + `icon chevron-down`).
- **CTA band**: `col grad=primary,accent c=white` > `page py64` > centered `h2`, `text`, `btn bg=white c=primary`.

## Content and app pages
- Reading column: `col maxw=720 mxa g16`, body `text s17 lh=1.65`.
- Settings / account: `col md:row g32` with a `col w220 hide md:show` of section links and a
  `col f g24` of `card`s with `input label=`; save button `btn` aligned `ae` at the end.
- Forms on the web: two columns from `md:` (`grid cols=1 md:cols=2 g16`), never wider than 720.

## Don'ts
- No `tabs` bottom bar, no status bar, no phone-sized `full` buttons on desktop (`full md:w200`).
- No fixed widths over 390 without a prefix or `maxw=`.
- Don't center long paragraphs; center only headlines and short intros.
