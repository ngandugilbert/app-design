---
name: forms-input
description: Forms, text inputs, pickers, validation and error messaging. Load for sign-up, checkout, profile editing, settings, booking or any screen that collects data.
---
# Forms & input

## Layout
- One column. Fields in the order people think (name → contact → details).
- Label above every field (`label=`), helper text below when needed (`cap`).
- Group long forms into sections (`section "Shipping"`), or split across steps with a
  progress indicator (`progress v=33` or `cap : Step 1 of 3`).
- Primary button at the end, full width: `btn "Save" full lg`. Secondary (`Cancel`) as
  `ghost` or in the bar.

## Choosing controls
| Data | Control |
|---|---|
| Free text | `input` / `textarea` |
| On/off setting | `toggle` (applies immediately) |
| Agree / multi-select | `check` |
| One of 2-4 options | `seg` or `radio` group |
| One of many | `item "Country" "Kenya" trail=chevron` → picker screen |
| Quantity | `stepper v=1` |
| Range | `slider v=40` |
| Date/time | `item "Date" "Fri, 12 Jul" icon=calendar trail=chevron` |

## Validation
- Validate on blur, not on every keystroke. Show the error next to the field:
```
col g6
  input "Email" icon=mail v=alex@pulse label="Email" bc=danger bd
  cap c=danger : Enter a valid email like name@example.com
```
- Error text says how to fix it, not just what is wrong.
- Success states are quiet (a check icon), errors are clear (`danger`), never both colors.

## Example: profile edit
```
screen EditProfile
  bar "Edit profile" back act=check
  col p16 g20
    col ac g8
      avatar src=face:12 size=88
      link : Change photo
    input "Full name" v="Alex Moreno" label="Name"
    input "Email" v="alex@pulse.app" icon=mail label="Email"
    textarea "Tell people about yourself" label="Bio"
    section "Preferences"
      list
        item "Units" "Metric" icon=ruler trail=chevron
        item "Weekly summary" icon=mail trail=toggle:on
    btn "Save changes" full lg
```
