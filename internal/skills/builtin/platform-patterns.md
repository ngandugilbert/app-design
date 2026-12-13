---
name: platform-patterns
description: iOS (Human Interface Guidelines) vs Android (Material 3) navigation and component conventions. Load when deciding navigation structure, bars, tabs, back behavior, FABs or sheets, or when the user mentions iOS or Android.
---
# Platform patterns

Set the platform once: `app "Name" device=ios` or `device=android`. Websites and desktop apps
(`device=web` / `device=desktop`) have their own skills: web-layout, desktop-app, responsive-design.

## Navigation structure
- **Tab bar** (`tabs`) for 3-5 top-level destinations used often. Icons + short labels
  (one word). The first tab is the home of the app. Never more than 5.
- **Push navigation** (`bar "Title" back`) for drilling into detail. Every non-root screen
  has a back affordance.
- **Modal / sheet** (`sheet`, `dialog`) for focused, interruptible tasks: filters, compose,
  confirm. Sheets have a clear title and one primary action.

## iOS
- Large titles on root screens: `bar "Inbox" large act=square-pen`; standard centered
  title on pushed screens: `bar "Message" back`.
- Bar actions are icons (`act=`) on the right, max 2.
- Primary actions: full-width button at the bottom, or a text action in the bar.
- Grouped settings: `list` of `item`s with `trail=chevron` / `trail=toggle`.
- Segmented controls (`seg`) for 2-4 peer views.
- Destructive confirmations: `dialog` or action `sheet`.

## Android (Material 3)
- Top app bar with left-aligned title: `bar "Inbox" act=search,more-vertical`;
  back arrow on pushed screens (`back`).
- **FAB** (`fab icon=plus`) for the single most important creation action on a screen.
- Bottom navigation (`tabs`) 3-5 items; filled pill highlight on the selected item.
- Chips (`chip`) for filters; `seg` less common than chips on Android.
- Snackbars (`toast`) for brief confirmations with an optional action.

## Both
- Search at the top of list screens: `input "Search" icon=search`.
- Pull important status into the first screen (balance, today's plan, next booking).
- Keep tab labels and icons consistent across every screen of the flow (same `tabs` block,
  only `sel=` changes), put it in a `def` if it repeats.

```
def MainTabs sel
  tabs sel=$sel
    tab "Home" icon=home to=Home
    tab "Search" icon=search to=Search
    tab "Saved" icon=heart to=Saved
    tab "Profile" icon=user to=Profile
```
Use as `MainTabs "0"` on Home, `MainTabs "2"` on Saved.
