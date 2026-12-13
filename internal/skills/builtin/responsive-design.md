---
name: responsive-design
description: How to make website and desktop screens adapt to every frame size with breakpoint prefixes (sm: md: lg: xl:), fluid grids, max widths and per-size navigation; includes a responsive dashboard pattern. Load whenever a website or desktop screen must work at more than one width, or looks broken at mobile or tablet size.
---
# Responsive design

Breakpoints follow the frame width, mobile first: base (under 640), `sm:` 640+, `md:` 768+,
`lg:` 1024+, `xl:` 1280+. A prefixed flag or key applies from that width up; later ones win.

## Toolkit
| Need | UIL |
|---|---|
| Stack on mobile, side by side later | `col md:row g16` |
| Columns that grow | `grid cols=1 md:cols=2 lg:cols=4` |
| As many cards as fit | `grid cols=auto:240 g16` |
| Readable width, centered | `col maxw=720 mxa` |
| Page container | `page` (max 1200, padding 16/24/32) |
| Only on wide frames | `hide lg:show` |
| Only on small frames | `lg:hide` |
| Bigger type on desktop | `h1 s32 md:s44 lg:s56` |
| More padding on desktop | `p16 md:p24 lg:p40` |
| Full-width button on mobile only | `btn "Go" full md:w200` |
| Different gap | `g12 lg:g24` |

## Process
1. Write the mobile layout first (390px): single column, everything readable.
2. Add `md:` for tablet: two columns, side-by-side media.
3. Add `lg:`/`xl:` for desktop: more columns, larger type, wider gaps, side panels.
4. Check with `view_responsive(screen)`; fix overflow, cramped rows and empty space.

## Navigation per size
- Websites: `nav` collapses into a menu button below 768px by itself. Add `open` to `nav`
  on a copy of the screen if you want to show the open menu.
- Apps: `sidebar` is full from 1024px, an icon rail from 768px and hidden below; on small
  frames add a `bar` with `act=menu` or a `tabs` row so navigation is still reachable.

## Responsive dashboard
```
screen Dashboard
  sidebar "Acme" logo=chart-pie
    item "Overview" icon=layout-dashboard on
    item "Customers" icon=users
    item "Billing" icon=credit-card
  bar "Overview" act=bell
    btn "Export" sm outline icon=download
  col p16 md:p24 g16 lg:g24
    grid cols=2 lg:cols=4 g12 lg:g16
      each "Revenue|$48.2k" "Customers|1,284" "Churn|2.1%" "MRR|$12.9k"
        card g4
          cap : $1
          h2 : $2
    col lg:row g16
      card f g8
        h3 : Revenue
        chart line=3,5,4,7,6,9,8,11 h220
      card lg:w360 g8
        h3 : Top plans
        list
          item "Pro" "612 seats" trail="$9.8k"
          item "Team" "310 seats" trail="$4.1k"
    table "Customer|Plan|Status|MRR" numeric=4
      tr "Globex|Pro|Active|$1,200"
      tr "Initech|Team|Trial|$0"
```

## Common mistakes
- Fixed `w600`+ on a website without a prefix: overflows the mobile frame. Use `maxw=`.
- `row` of 3-4 cards with no `md:row`/`wrap`: squashed on mobile.
- Tiny text at 1440 because sizes were tuned only for 390: scale headings with prefixes.
- Hiding important content on mobile: reorder or stack it instead.
