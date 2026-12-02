# Senior CMS Developer Task (Shopify): Ropstam Solutions

**Product Bundle Builder.** An Online Store 2.0 section where customers pick one item from each of up to 3 merchant-defined product groups, see the bundle price update live, and add the whole bundle to the cart with a single Ajax request. No apps and no libraries: Liquid, CSS and vanilla JavaScript only.

[![Theme Check](https://github.com/arshadshah440/ropstam-senior-cms-task-shopify/actions/workflows/theme-check.yml/badge.svg)](https://github.com/arshadshah440/ropstam-senior-cms-task-shopify/actions/workflows/theme-check.yml)

## Live demo

| | |
| --- | --- |
| Store | Ropstam Task Store (Shopify development store, Horizon 4.5 as the live theme) |
| Bundle builder page | **https://ropstam-task-store.myshopify.com/pages/bundle-builder** |
| Storefront password | `<password>` (development stores are password-protected) |

![Bundle builder on the live store](docs/screenshots/live-bundle-builder.jpg)

The demo is a "Snowboard Starter Pack" built from 3 groups:

| Group | Source | What it demonstrates |
| --- | --- | --- |
| Pick your board | Product list | A product with 5 colour variants, a product on sale (compare-at price), a fully sold-out product |
| Pick your wax | Product list | A 3-variant product, a product with low stock ("Only 3 left") |
| Add an accessory | Collection | Sizes where one size is sold out and one is low on stock, a sale item |

---

## Repository layout

The repo mirrors a theme's folder structure, so the files can be copied straight into any Online Store 2.0 theme.

```
.
├── sections/bundle-builder.liquid          # Section markup, schema, presets, no-JS form fallback
├── snippets/bundle-builder-option.liquid   # One selectable product (card, variant picker, stock state)
├── assets/bundle-builder.js                # <bundle-builder> custom element (selection, pricing, cart add)
├── assets/bundle-builder.css               # Scoped, theme-aware styles
├── templates/page.bundle-builder.json      # Page template with a 3-group preset
├── locales-merge/en.default.json           # Storefront translations to merge into the theme's locale
├── scripts/merge-locale.mjs                # Safe locale merge (JSONC-aware, keeps the theme's keys)
├── scripts/theme-check.mjs                 # Theme Check runner scoped to the bundle builder files
└── .github/workflows/theme-check.yml       # Shopify Theme Check inside Horizon on every push
```

---

## Installation

### With Shopify CLI

```bash
# 1. Work on a copy of your theme (or a fresh Horizon / Dawn)
shopify theme pull --store your-store.myshopify.com --theme <theme-id>

# 2. Copy the section files in
cp -r ../ropstam-senior-cms-task-shopify/{sections,snippets,assets,templates} .

# 3. Merge the translations into the theme's English locale. The script keeps the
#    theme's own keys and header comment, and understands commented (JSONC) locale files.
node ../ropstam-senior-cms-task-shopify/scripts/merge-locale.mjs locales/en.default.json

# 4. Preview, then push as an unpublished theme for review
shopify theme dev --store your-store.myshopify.com
shopify theme push --unpublished --store your-store.myshopify.com
```

### Merchant setup

1. **Online Store > Pages > Add page**, choose the **`page.bundle-builder`** template, and save. (Or add the **Bundle builder** section to any template in the theme editor.)
2. In the theme editor, each **Product group** block (up to 3) takes either **Products** (a hand-picked list, which takes priority) or a **Collection**.
3. Section settings: heading, description, bundle name (saved on every cart line), products per group, low-stock threshold, combined compare-at price, button label, success message, and what happens after adding (see below).

**After adding to cart** (section setting `after_add`):

| Option | Behaviour |
| --- | --- |
| Stay on page and reset the selection (default) | The theme's cart drawer or counter refreshes, then every group is cleared (radios unchecked, variant pickers back to their default variant, card prices and stock labels restored) so the customer can build another bundle. The success message stays visible. |
| Go to checkout | The form stays locked with "Bundle added. Taking you to checkout..." and the browser goes to the locale-aware `/checkout`. The live demo uses this option. |
| Go to cart page | Same, but to the cart page. |

Coming back from checkout with the Back button always shows a clean form: the form has `autocomplete="off"` so the browser does not restore old radio choices on reload, and a `pageshow` handler unlocks and resets the form when the page comes from the back/forward cache.

Groups without products are skipped, so a half-configured section never produces an impossible bundle. An empty section shows setup instructions in the theme editor and renders nothing on the storefront.

---

## How each requirement is met

| Requirement | Implementation |
| --- | --- |
| a. Section with schema for up to 3 collections or product lists | `max_blocks: 3`. Each `group` block has a `product_list` (up to 12) and a `collection` setting. The preset creates 3 groups, so the section works straight after "Add section". |
| b. Pick 1 item per group to build a 3-pack | Each group is a `<fieldset>` of native radio inputs styled as cards. Multi-variant products show a variant `<select>` once chosen; sold-out variants are disabled in it. |
| c. Live price and a single `/cart/add.js` call | The total is calculated in integer cents from Liquid-rendered data attributes (no extra requests) and formatted with the shop's `money_format`. All items go in **one** `POST` to `routes.cart_add_url` + `.js` (locale-aware), each with the same line item properties (see below). |
| d. Stock validation, loading states, no reloads, no libraries | Sold-out products and variants are disabled and labelled; low stock shows "Only X left". Shopify's 422 responses (for example "You can only add 2 of this item") are shown with Shopify's own message. Network failures and a 15-second timeout are handled. While adding, the form gets `aria-busy`, a spinner and status text, and double submits are blocked. Vanilla JS only. |

### Line item properties

Every line in a bundle gets:

| Property | Example | Visible at checkout |
| --- | --- | --- |
| `Bundle` | `Snowboard Starter Pack` | Yes |
| `_bundle_id` | `9b2f...` (UUID shared by the 3 lines) | No (underscore prefix) |
| `_bundle_position` | `1/3`, `2/3`, `3/3` | No |

`_bundle_id` links the lines in the cart, at checkout and on the order, so fulfilment, analytics or a Shopify Function can treat them as one bundle.

---

## Theme compatibility

The section is theme-agnostic, with integrations for both of Shopify's reference themes:

| | Horizon | Dawn and Dawn-based themes | Any other theme |
| --- | --- | --- | --- |
| Cart refresh after adding | Dispatches Shopify Standard Events `CartLinesUpdateEvent` (and `CartErrorEvent` on failure), which Horizon's cart drawer and cart counter listen to | Calls `<cart-drawer>` / `<cart-notification>` `renderContents()` with sections rendered in the same request | Inline confirmation with a "View cart" link, plus a `bundle-builder:added` DOM event |
| Colours | `--color-primary-button-*` variables | `--color-button` / `--color-button-text` | Neutral fallbacks |
| Page width | `.section` grid and `page-width-normal` | `.page-width` | Content width |

Text and border colours come from the theme's text colour (`currentColor` with `color-mix()`), so the section fits any colour scheme, light or dark.

---

## Engineering notes

- **Custom element.** `<bundle-builder>` initialises itself in `connectedCallback`, so it also re-initialises when the theme editor re-renders the section. No `shopify:section:load` listeners are needed.
- **Integer cents.** Prices are summed as integers to avoid floating-point errors (`0.1 + 0.2 !== 0.3`).
- **Minimal DOM work.** Only the text nodes and attributes that change are written, always with `textContent`.
- **Progressive enhancement.** The section is a real `<form action="/cart/add">` with `items[n][id]`, `items[n][quantity]` and `items[n][properties][Bundle]` fields and `required` radios. If JavaScript fails to load, customers can still add the bundle (using each product's first available variant) with a normal page post.
- **Translations.** Every customer-facing string uses `| t` keys under `sections.bundle_builder`. Merchant-editable copy (heading, description, button label, success message, bundle name) lives in section settings.
- **Performance.** CSS and JS load only where the section is used (`defer`). Product images use `image_url` + `image_tag` with `widths`, `sizes` and lazy loading.
- **Accessibility.**
  - Native radios give arrow-key navigation within a group.
  - Each group has a `<legend>` with a screen-reader "Step 1 of 3" prefix.
  - Stock messages are linked with `aria-describedby`.
  - The submit button uses `aria-disabled` rather than `disabled`, so it stays focusable; pressing it on an incomplete bundle marks the missing groups `aria-invalid` and moves focus to the first one.
  - Results are announced through a `role="status"` live region.
  - Touch targets are at least 44px, and motion respects `prefers-reduced-motion`.

---

## Testing performed

| Check | Result |
| --- | --- |
| Shopify Theme Check (`@shopify/theme-check-node`) inside Dawn, and in CI inside Horizon | 0 errors in the bundle builder files. One intentional warning in Horizon: `page-width` is Dawn's layout class, kept for Dawn compatibility. |
| Shopify's own validation on upload to the store | Caught one schema issue Theme Check does not check: a select option label over 50 characters. Fixed in `fix: shorten after_add option label`. |
| Uploaded files vs repository | MD5 checksums of all 4 files on the store match this repo |
| Browser tests (Chrome via Playwright, section rendered with mock data, cart API mocked) | Empty-group validation, keyboard selection, variant switching (price and stock update), shared `_bundle_id` in the payload, a double click sends one request, loading state, 200 / 422 / network-failure handling, fully sold-out group, 390px mobile layout |
| Horizon integration (Standard Events stubbed through an import map) | `CartLinesUpdateEvent` dispatched with all 3 lines and resolved with the updated cart; on failure the promise is rejected and `CartErrorEvent` is dispatched |
| Live store, real Cart API (Horizon, Chrome) | Board (Powder variant) + low-stock wax + 160 cm bag: total **$797.95** matches. One request added 3 lines sharing one `_bundle_id`, positions `1/3`, `2/3`, `3/3`, `Bundle: Snowboard Starter Pack`. Horizon's cart counter updated through Standard Events, and the success message appeared. |
| Live store, stock limit | Only 2 of the 160 cm bag exist. The 2nd bundle was added; the 3rd was refused with Shopify's message "The maximum quantity of this item is already in your cart". Shopify rejected the whole request, so **no partial bundle** reached the cart. |
| Live store, after-add options (Horizon, Chrome) | **Go to checkout**: one click added board + wax + bag (**$803.90**, 3 linked lines) and landed on Shopify checkout with all three lines showing `Bundle: Snowboard Starter Pack`. Pressing Back showed an empty, unlocked form ($0.00, nothing selected). **Stay and reset** was tested in a local browser: selection cleared, success message kept, cart updated. |
| Live store, stock display | Sold-out board greyed out and not selectable. Sold-out 155 cm bag disabled in the size picker. "Only 3 left" / "Only 2 left" low-stock labels. Compare-at prices shown. Loading state (`aria-busy`, spinner, status text) visible during each request. |

| After adding the bundle on the live store | 390px mobile layout (local browser test) |
| --- | --- |
| ![Bundle added on the live store](docs/screenshots/live-bundle-added.jpg) | ![Mobile layout](docs/screenshots/mobile-390px.png) |

---

## Assumptions and limitations

- **Bundle price = the sum of the chosen variants.** The task asks for a live bundle price, not a discount. To discount bundles, pair the section with a Shopify automatic discount or a Discount Function targeting lines that share `_bundle_id`. That is checkout logic, so it is out of scope for a theme section.
- **Linked, not merged.** The lines are linked by properties but stay separate cart lines, so a customer can remove one item. A true single "parent" bundle line needs the Cart Transform API (Shopify Functions). That's the natural next step and a deliberate trade-off here.
- **Stock shown is a snapshot from page load.** The Cart API is the final authority, and its 422 message is shown to the customer if stock changed meanwhile.
- **Demo products.** Four accessory products (wax, board bag, stomp pad, lock) were added to the development store to demonstrate low stock, sold-out variants and sale prices. They have no product photos, so they show Shopify's placeholder image.
