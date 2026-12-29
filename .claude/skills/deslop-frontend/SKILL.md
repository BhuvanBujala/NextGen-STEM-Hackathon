---
name: deslop-frontend
description: Use when designing, building, restyling or reviewing any web interface in this project, or when a page looks generic, templated or AI-made.
---

# De-slop frontend design

Sources: https://platform.claude.com/cookbook/coding-prompting-for-frontend-aesthetics and https://superdesign.dev/blog/claude-code-design-prompts (the second is a vendor blog; its product claims are unverified). Use together with the `frontend-design` skill. The user's own direction always wins.

## Before coding
1. Audit what exists: styles, fonts, components. Reuse before adding.
2. Name one direction drawn from the subject. State the fonts, colors and layout idea.
3. Ask for a reference screenshot if the user has one. A real reference helps more than adjectives.

## Choices
- **Type:** avoid Inter, Roboto, Open Sans, Lato, Arial and system defaults, and don't drift to Space Grotesk instead. Use strong contrast in weight and size (about 3x between display and body).
- **Color:** one dominant color and one sharp accent, as CSS variables. No purple gradient on white.
- **Motion:** one well-planned moment, not effects everywhere. CSS first. Respect reduced motion.
- **Background:** give it depth that suits the subject. On a map, the map is the background.
- **Layout:** 8px spacing rhythm. Build hierarchy with size and space before borders and boxes.

## Avoid
Three rounded cards in a row, centered-everything heroes, faint shadows on everything, emoji feature cards, placeholder text, near-duplicate buttons.

## Before saying it's done
- Cover loading, empty, error, stale-data, long-text and phone states.
- Screenshot it, list specific differences from the direction or reference, fix them, and screenshot again. "Looks good" is not evidence.

## FloodGuard direction
Keep the painted river gauge staff as the signature control, with Barlow type and enamel white, ink and river blue. Risk colors must stay readable for color-blind users and never be the only signal. Don't let polish imply more certainty than the model has.
