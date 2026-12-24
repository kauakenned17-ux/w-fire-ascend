# Design — Weapon skin cases

## Intent
Replace the global-only cosmetic shop experience with a weapon-specific skin collection and a CS-style case-opening reveal, while preserving the existing game, weapon buy menu, profile economy, and stable Pages URL.

## Scope
- One unique cosmetic skin for each of the 15 weapon IDs.
- One virtual-currency case containing all 15 skins.
- Public odds: Common 55%, Rare 28%, Epic 13%, Legendary 4%.
- Case cost: 100 W-COINS (legacy `P.coins` remains the stored W-COINS balance).
- Duplicate drops return 60 W-COINS; no real-money purchase, cash-out, or gameplay advantage.
- Weapon-specific inventory and equipped-skin mapping persisted in the existing profile.
- Animated horizontal roulette with a final reward reveal.
- Persist the pending result before animation so refreshing or navigating away cannot consume coins without awarding the skin.
- Keep the old global camo selection available in Personalização for compatibility; new per-weapon skins take precedence visually.

## Approaches
1. Reuse the existing global camo — rejected because one camo applies to every weapon and does not provide weapon-specific ownership.
2. Create 15 separate static model files — rejected for the first collection because it adds asset weight and complicates the existing GLB pipeline.
3. Procedural material treatments keyed by weapon and skin — selected: keeps the current GLB/procedural weapon assets, adds no downloads, and persists compact skin IDs.

## Constraints and calls
- The existing `P.coins` balance is retained as W-COINS to avoid breaking old profiles, missions, and rewards.
- ASCEND COINS is added as a separate zero-initialized balance for future special content; this first case uses W-COINS only.
- Skins are cosmetic and do not modify damage, recoil, cadence, hitboxes, or weapon handling.
- The current match-round buy system remains untouched.
- Existing profile-cosmetic purchases (titles, icons, effects, and legacy profile skins) remain available below the new weapon case.
- Guest profiles are session-only under the current auth design; account-backed profiles continue using the existing save endpoint.

## Acceptance
- Shop shows cost and odds before opening.
- Opening is blocked when balance is insufficient.
- Each roll selects a skin with the published rarity distribution.
- Duplicate compensation is shown and persisted.
- Inventory allows equipping only owned skins on their matching weapon.
- Equipped skin appears in weapon GLB and procedural fallback paths.
- Existing profile fields, old cosmetics, and weapon buy flow remain intact.
