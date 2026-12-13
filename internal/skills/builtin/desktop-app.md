---
name: desktop-app
description: Window layout, navigation, density and data-view patterns for desktop apps (device=desktop): sidebars, menu bars, toolbars, tables, inspectors, editors and settings windows. Load when designing or fixing any desktop app screen.
---
# Desktop app layout

## Window skeleton
```
screen Projects
  menubar "File" "Edit" "View" "Window" "Help"
  sidebar "Studio" logo=layers
    item "Home" icon=house
    item "Projects" icon=folder on trail="12"
    item "Assets" icon=image
    section "Pinned"
      item "Spring launch" icon=star
  bar "Projects" "12 projects" act=search
    btn "Import" sm outline icon=upload
    btn "New project" sm icon=plus
  col p20 g16
    ...content...
  statusbar "All changes saved" "12 items" "Zoom 100%"
```
- `sidebar` is the primary navigation (5-9 items, grouped with `section`). It becomes an icon
  rail between 768 and 1023px: every `item` needs an `icon=`.
- `bar` is the toolbar: title (+ subtitle count), actions as `act=` icons and `sm` buttons.
- `menubar` and `statusbar` are optional; use them for document apps (editors, tools).

## Density
- Body text 13-14px (`s13`, `s14`), list rows 32-40px, `sm` buttons, `g8`-`g12` gaps,
  content padding `p16`-`p24`. Desktop users expect more on screen than phones.
- Radius smaller than mobile (6-10). Use `bd` borders and hairline `div`s more than shadows.

## Data views
- **Table**: `table "Name|Owner|Updated|Size" numeric=4` with `tr "…|…|…|…"`; mark the
  selected row `on`. Put filters above in `row g8` (`input "Filter" icon=search w240`, `chip`s).
- **Grid of items**: `grid cols=auto:200 g16` of `card`s with `img h120` and a caption.
- **Master / detail**: `row hf as` with a `col w320 bd` list and a `col f p24` detail.
- **Inspector**: right panel `col w280 p16 g12 bg=surface bd` with grouped fields; hide it in
  small windows with `hide lg:show`.

## Editors
`row hf as` of [canvas or document `col f bg=bg`] + [inspector]. Top `bar` holds the document
name, `seg` for modes and share/export buttons. Empty states: centered `col g12 ac` with an
icon, one sentence and a button.

## Settings window
`sidebar` of categories (General, Account, Appearance, Shortcuts) and a `col p24 g20 maxw=640`
of `section`s with `toggle "Label"` rows, `seg`, `input label=` and `btn sm`.

## Dialogs and panels
`dialog "Delete project?" "This can't be undone." w=420` with right-aligned `row g8 je`
buttons. `sheet` opens as a side panel on desktop: use it for create/edit forms.

## Don'ts
No bottom `tabs`, no `fab`, no phone-sized 48-56px controls, no hamburger menus.
