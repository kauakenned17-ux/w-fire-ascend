# W FIRE ASCEND — QA round: remote weapons and soldier outfits

> **Superseded by the newer movement/uniform review:** the earlier prototype below described eight outfit color variants. The current design is now exactly two fixed team uniforms (FIRE and ASCEND), with slide/jump tuning and character-proportion fixes documented in [QA_AUDIT_2026-12-26-slide-jump-two-uniforms.md](./QA_AUDIT_2026-12-26-slide-jump-two-uniforms.md). Do not use the earlier eight-variant description as the current design.

Date: 2026-12-26
Branch: `fix/remote-weapons-outfit-variants-preview-2026-12-26`
Base: `main` at `e8fc2724dccd5931270e3cc0ee4c7a4728d03f1b`
Prototype commit: `63bfc0c4e47bb78ebaff36b6f2b73f2d05fbe383`

## Scope
- Make every remote avatar visibly hold the weapon ID broadcast in multiplayer state messages.
- Give soldier clones stable, deterministic tactical color variants per player, grouped by team.
- Preserve the existing Soldier GLB rig, SkeletonUtils cloning, animation clips, hitboxes, and Worker protocol.
- No production deploy, merge to `main`, or change to the official live game was made.

## Root-cause assessment from static inspection
1. The Worker already validates the incoming weapon ID against its server-side weapon allowlist and broadcasts the sanitized `w` value in each remote `state` packet. The Worker file was not changed.
2. The Soldier client previously looked up only two exact hand-node names. If neither matched, it attached the weapon to the entire rig root, which can place the weapon inside/near the character body instead of in the hand.
3. The Soldier model's material was reused without per-player tinting, so different player clones shared the same clothing appearance.

## Changes in prototype
- Added normalized bone-name matching for the right hand and a right forearm fallback; if neither is present, uses a visible root-space fallback anchor and logs a warning.
- Stored the weapon attachment parent on character userData so weapon swaps replace the weapon at the same attachment point.
- Creates each remote avatar with the current weapon from the server state instead of creating a default pistol and waiting for a later packet.
- Preserves team 0 instead of collapsing it through a truthy fallback.
- Added four deterministic colorways for each team (eight total); variants are selected from player/bot identity and team.
- Creates cached material clones for palette variants; face/skin meshes are left untinted.
- No new bones, animation clips, hitbox changes, UI changes, or Worker protocol changes.

## Eleven individual reviews

1. **Code Inspector — static PASS.** Main inline game script passed JavaScript syntax parsing with `new Function`. Checked that all patched function anchors exist and that remote weapon state is normalized and carried into avatar creation.
2. **3D Model Inspector — partial/static PASS.** Existing project audit records the Soldier GLB as glTF 2.0 with one skin, 25 Mixamo joints and 36 animation clips. New code normalizes several common right-hand node-name spellings and uses forearm/root fallbacks. The actual bone-name match and weapon transform have not been verified in a live Three.js scene.
3. **Graphics Master — pending visual test.** Eight team/identity color variants are wired to cloned materials. No browser screenshot or lighting/shadow review has been performed.
4. **Performance Engineer — static review only.** Variant materials are cached by source material and tint; no new meshes, bones, or per-frame outfit loops were added. FPS, GPU memory and draw-call counts were not measured.
5. **Character Specialist — partial/static PASS.** Existing skeleton and animation actions are preserved; weapon mount follows the matched hand/forearm node when found. Real grip, idle, jog, sprint and crouch poses remain to be inspected in-game.
6. **Gameplay Tester — not run.** Weapon selection state is sent through the existing state packet and remote weapon replacement is wired. No real firing, aiming, reload, weapon-swap or death/respawn session was played.
7. **Network Engineer — static PASS / live test pending.** Worker already broadcasts validated `w`; unchanged protocol is reused. No two-client WebSocket session was run after this patch.
8. **Security Auditor — static PASS.** No new network message type or trust boundary was added. Worker allowlist validation remains unchanged. No penetration/abuse test was run.
9. **UI/UX Inspector — scope reviewed.** HUD and menus were not changed. Team/appearance color readability needs a live gameplay check at normal camera distance and on low settings.
10. **QA Director — partial.** Prototype is isolated on a development branch and the main branch remains unchanged. JavaScript syntax is checked; two-client, visual, performance and regression tests are still acceptance criteria.
11. **DIABO — adversarial review.** Biggest remaining risk is pretending a static code patch proves the player can see a weapon: bone names and the fallback's final pose must be inspected in the actual model. A second risk is palette classification on the GLB meshes; some meshes may receive an imperfect zone tint. Do not merge or publish until a two-client test confirms held weapons, swaps, team assignment, respawn and visible outfit differentiation.

## Acceptance checklist before merge/deploy
- [ ] Open two real clients and join the same room.
- [ ] Confirm both clients see the other player's held weapon.
- [ ] Swap pistol/rifle/karambit and confirm the remote weapon changes.
- [ ] Confirm weapon stays in hand through idle, movement, sprint, reload and respawn.
- [ ] Confirm blue/FIRE and orange/ASCEND remain distinguishable.
- [ ] Confirm different players on the same team have visibly different outfit variants.
- [ ] Check FFA/other non-team modes and bots for consistent variants.
- [ ] Check low graphics settings and measure FPS/memory on target hardware.
- [ ] Review screenshots/video before merging.

## Honest status
Static syntax and wiring checks passed. This prototype is not yet validated in a live browser multiplayer match, has not been deployed, and is not approved for production.
