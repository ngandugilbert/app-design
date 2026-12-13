---
name: states-feedback
description: Empty, loading, error, success and offline states plus confirmations and toasts. Load when the user asks for edge cases, a complete flow, or when a screen would otherwise be blank or ambiguous.
---
# States & feedback

Every data screen has at least: **loaded**, **empty**, **loading**, **error**. Design the
loaded state first, then add the others as separate screens named `HomeEmpty`,
`HomeError`… so they're reviewable side by side.

## Empty state
Explain what goes here, why it's empty, and the one action that fills it.
```
col p32 g12 ac jc hf
  icon inbox size=56 c=muted
  h3 tc : No trips yet
  text tc c=muted : Trips you book or save will show up here.
  btn "Explore destinations" to=Explore
```
- First-use empty ≠ "no results": for search, say what was searched and suggest a fix
  ("No results for 'pizzq'. Check the spelling or try 'pizza'.").

## Loading
- Skeletons over spinners for content: gray blocks shaped like the content.
```
card g10
  row g12 ac
    col w40 h40 rf bg=border
    col f g6
      col h12 w60% r6 bg=border
      col h10 w40% r6 bg=border
```
- Spinners only for short actions (inside buttons).

## Error
Plain language, what happened, what to do. Keep the user's data.
```
col p32 g12 ac jc hf
  icon wifi-off size=48 c=danger
  h3 tc : You're offline
  text tc c=muted : Check your connection and try again. Your draft is saved.
  btn "Try again" outline
```

## Success & confirmation
- Small successes → `toast "Saved" icon=check`.
- Big moments (order placed, goal reached) → dedicated screen or `sheet` with a summary
  and the next step.
- Destructive actions → `dialog "Delete trip?" "This can't be undone."` with `Delete`
  (`danger`) and `Cancel` (`ghost`).
