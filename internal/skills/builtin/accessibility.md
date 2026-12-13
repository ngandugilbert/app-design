---
name: accessibility
description: Accessibility checklist for mobile designs - contrast, target size, text scaling, color independence, clear labels. Load when reviewing a design, when asked to polish, or before finishing a multi-screen flow.
---
# Accessibility checklist

Run this on every screen before you finish (use `view_screen` to check visually):

1. **Contrast**: body text ≥ 4.5:1 on its background; icons and large text ≥ 3:1.
   Watch: `muted` text on `surface` in dark themes, white text on light primaries,
   text over photos (add a dark gradient overlay or put text below the image).
2. **Touch targets**: ≥ 44×44 (iOS) / 48×48 (Android). Small icons need `iconbtn`
   (or padding), not a bare `icon` with `to=`.
3. **Don't rely on color alone**: pair status colors with an icon or label
   (`icon circle-check c=success` + "Paid").
4. **Labels**: every input has `label=`; icon-only buttons appear only for universal
   icons (search, back, close, more, share); otherwise add text.
5. **Text size**: body 15+, captions 12+. Never put essential info in captions only.
6. **Hierarchy & order**: reading order top→bottom matches importance; one H1 per screen.
7. **Motion & time**: no auto-advancing carousels for essential content; codes have a
   visible resend option.
8. **Errors**: explain how to fix, in text, next to the field.
9. **Dark mode parity**: if the theme is `dark`, re-check 1 and 3.

When you fix accessibility issues, mention them briefly in your reply so the user learns
the reasoning (e.g., "darkened the primary to #4F46E5 for 4.6:1 contrast on white").
