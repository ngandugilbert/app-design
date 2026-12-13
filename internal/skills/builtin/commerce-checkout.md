---
name: commerce-checkout
description: Product listing, product detail, cart, checkout and order tracking for shopping, food delivery and booking apps. Load for any buying, ordering or payment flow.
---
# Commerce & checkout

## Flow
Browse (`Home`/`Catalog`) → `Product` → `Cart` → `Checkout` → `OrderPlaced` → `Tracking`.
Keep the cart reachable everywhere (bar action `act=shopping-bag` or a tab with `badge=`).

## Product card
```
def Product name price seed
  col g8
    stack
      img src=pic:$seed h160 r16
      col p8 ae
        iconbtn icon=heart bg=white size=32
    text sb lines1 : $name
    row jb ac
      text b : $price
      iconbtn icon=plus bg=primary c=white size=32
grid cols=2 g12
  Product "Linen shirt" "$48" "shirt"
  Product "Canvas tote" "$24" "tote"
```

## Product detail
Big image (or `dots` carousel) → name, price, rating (`rating v=4` + `cap : 4.6 · 212
reviews`) → options (`seg` for sizes, color chips) → description → `btn "Add to cart" full
lg` at the end.

## Cart
- Line items: `item "Linen shirt" "Size M · Blue" img=pic:shirt trail="$48"` with a
  `stepper` for quantity.
- Summary card: subtotal, delivery, discounts, **total** (bold, larger). Promo code input.
- One primary CTA: `btn "Checkout · $96.00" full lg`.

## Checkout (single page when possible)
Sections in order: Delivery address → Delivery time → Payment method → Order summary.
Each section is a tappable `item` showing the current choice with `trail=chevron`.
```
section "Payment"
  list
    item "Visa •••• 4242" "Expires 08/27" icon=credit-card trail=chevron
    item "Apple Pay" icon=smartphone trail=chevron
btn "Pay $96.00" full lg icon=lock to=OrderPlaced
cap tc : Secure payment · Cancel anytime before dispatch
```
- Show the total on the pay button. Repeat key costs; no surprises at the last step.

## After purchase
Confirmation with order number, ETA and a clear next step (`Track order`). Tracking uses a
vertical timeline (`list` of steps with check icons) and, for delivery, a `map`.
