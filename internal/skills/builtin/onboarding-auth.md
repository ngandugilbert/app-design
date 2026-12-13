---
name: onboarding-auth
description: Welcome, onboarding carousels, sign up / sign in, verification codes and permission prompts. Load when designing the first-run experience or any account flow.
---
# Onboarding & authentication

## Principles
- Show value before asking for anything. Account creation comes after the user sees why.
- Max 3 onboarding pages; each = one benefit (illustration + 1 headline + 1 line).
- Always offer a way out: `Skip` on carousels, `Continue as guest` where it makes sense.
- Social sign-in (Apple/Google) above email; Apple first on iOS.
- Ask for permissions (notifications, location) in context, with a pre-prompt explaining why.

## Welcome / carousel
```
screen Welcome
  col p24 g24 hf
    spacer
    img "Plan your week" h280 r24
    col g8
      h1 tc : Plan meals in minutes
      text tc c=muted : Weekly menus built around what you already have.
    dots n=3 sel=0
    spacer
    btn "Get started" full lg to=SignUp
    link tc to=SignIn : I already have an account
```

## Sign up / sign in
```
screen SignUp
  bar "" back
  col p24 g16
    h1 : Create account
    text c=muted : Save your plans and sync across devices.
    btn "Continue with Apple" full icon=apple bg=text c=bg
    btn "Continue with Google" full outline icon=globe
    row ac g12
      div f
      cap : or
      div f
    input "Email" icon=mail label="Email"
    input "Password" icon=lock trail=eye label="Password"
    btn "Create account" full lg to=Verify
    cap tc : By continuing you agree to the Terms and Privacy Policy.
```
- Label every field; placeholder text is not a label.
- Show password rules up front, not after failure.
- Primary button disabled-looking (`o50`) only if you're illustrating an invalid state.

## Verification code
```
row g10 jc
  rep 6
    card w44 h52 p0 center
      h2 : $i
```
Add `cap tc : Resend code in 0:24` and a `link` to change the email.

## Permission pre-prompt
A full screen or `sheet` with icon, 1 headline, 1-2 reasons, `Allow` (primary) and
`Not now` (ghost). Never block the app if declined.
