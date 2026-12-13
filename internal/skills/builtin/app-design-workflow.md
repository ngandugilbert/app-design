---
name: app-design-workflow
description: How to work inside App Design end to end - planning a flow, theme first, streaming screens, checking renders and issues, handling comments. Load at the start of any new app or multi-screen request.
---
# Working in App Design

## The loop
1. **Understand the request.** Identify the app's purpose, primary user, the 1-3 core tasks,
   and the platform (`app ... device=ios|android`). If the request is vague, pick sensible
   defaults and say what you assumed in one sentence, don't stall with questions.
2. **Plan the flow** before drawing: list the screens (5-7 max for a first pass) and the
   path between them. Name screens with nouns: `Onboarding`, `Home`, `Detail`, `Checkout`.
3. **Theme first.** If `theme` in `app.ui` is still the default and the user didn't pick a
   style, choose a palette + font pairing that fits the brand (see the typography-color
   skill), then write `theme`. Put shared components (`def`) in `app.ui` too.
4. **Build screens one file each**, streamed as ```` ```ui name.ui ```` blocks, top to bottom.
   Start with the most important screen (usually Home).
5. **Look at it.** Call `view_screen` after each new screen. Fix what looks wrong before
   moving on: misalignment, cramped spacing, text clipping, weak contrast, empty space.
6. **Check issues.** Re-read `.appdesign/issues.txt`; it must say `No issues.`
7. **Link the prototype:** `to=Screen` on buttons, list items and tabs so Prototype mode
   (P) walks the flow.
8. **Report briefly:** what you made, what you assumed, what to try next (2-4 lines).

## Editing existing designs
- Read the file first; change the smallest thing that satisfies the request.
- Small tweaks → targeted edit tool. Large restructure → re-stream the whole file.
- Never change the user's chosen theme unless asked.

## Comments from the user
Batches arrive as `[C<n>] <element> (file:line)` + the exact source line + the comment.
Address every one, then end your reply with one line per comment:
`[C3] Increased avatar to 96px and added a primary ring.`

## Quality bar for every screen
- One clear primary action per screen; secondary actions visually quieter.
- Real-looking content (names, prices, dates): never "Lorem ipsum" or "Item 1".
- Consistent spacing rhythm (p16/g12/g16), consistent radius from the theme.
- Every list has a sensible number of items (3-6) and an obvious tap target.
