# Implementation plan — Weapon skin case shop

1. Add a 15-skin catalog with weapon ID, rarity, visual palette, and unique pattern. Add migration-safe profile defaults for owned/equipped skins and ASCEND COINS. Keep legacy P.coins as W-COINS.
2. Add a per-weapon material treatment and apply it consistently to procedural models and GLB-loaded models. Preserve original model transforms and existing fallback behavior.
3. Replace only the cosmetic shop page with a case screen: price, visible odds, roulette strip, reward reveal, duplicate compensation, and owned-skin collection. Add equip controls to Personalização.
4. Wire open/equip actions through the existing delegated page click handler; persist through saveP and refresh the current viewmodel when relevant.
5. Verify source invariants and JavaScript syntax, inspect the final diff, then open a PR. Do not merge or deploy until reviewed.
