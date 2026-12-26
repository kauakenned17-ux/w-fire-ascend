# W FIRE ASCEND — QA: two team uniforms, slide and jump tuning
Date: 2026-12-26
Branch: `fix/remote-weapons-outfit-variants-preview-2026-12-26`
Base: `main` at `e8fc2724dccd5931270e3cc0ee4c7a4728d03f1b`

## Approved design direction
- Exactly two fixed team uniforms, not per-player random variants:
  - **Team A — FIRE:** FIRE 03 palette: body `#91A59C`, lower `#5C6D61`, dark gear `#31473D`, accent `#62A69C`.
  - **Team B — ASCEND:** ASCEND 03 palette: body `#A88B74`, lower `#665040`, dark gear `#3A2D24`, accent `#C17B4D`.
- No outfit selection is randomized by player ID. All players on the same team receive the same uniform.
- Preserve the current Soldier GLB, skeleton, animation clips, weapon attachment, hitboxes and collision rules.

## Movement changes in this prototype
- Slide duration: `0.92s → 1.02s` (about 10.9% longer).
- Slide cooldown: `0.95s → 1.02s`.
- Slide animation playback: `0.88×` speed (about 13.6% longer clip timing). Crouch-walk fallback is `0.92×`.
- Existing slide speed curve is retained; the duration extension adds about 10.9% to theoretical travel distance.
- Player jump velocity: `8.6 → 9.1`; bot jump velocity: `8.4 → 9.0`.
- With gravity `24`, the theoretical player jump apex changes from about `1.54m` to `1.73m` (about 12% higher). This is a physics estimate, not a measured in-game height.
- Hooked the existing `jump_start`, `jump_air` and `jump_land` clips to character animation state.
- The inspected Soldier GLB has `crouch_walk`, `jump_start`, `jump_air` and `jump_land`; it does **not** contain a dedicated `slide` animation. The slide state therefore uses the existing crouch-walk clip at reduced playback speed rather than pretending a dedicated slide clip exists.
- Removed whole-character vertical scaling from both AI character updates and remote multiplayer avatars. Crouch/slide pose is now left to the skeleton animation, while collision/height data remains in the game physics.
- Respawn clears slide and landing-animation state.
- Client now sends cosmetic `sliding` and `jumping` flags; Worker relays sanitized booleans. Slide is relayed only when the player is in the low-height state. No combat authority or hitbox calculation changed.

## Static validation performed
- Frontend inline JavaScript parsed successfully with `new Function`.
- Worker parsed successfully after removing its Cloudflare module import/export wrappers for syntax checking.
- Soldier GLB JSON was inspected: 36 animation clips, Mixamo skeleton joints including `mixamorig:RightHand`, and the jump/crouch clips listed above.
- Static assertions confirmed two team palettes, no random outfit helper, updated slide/jump constants, jump animation wiring, slide/jump network flags, and removal of both whole-body Y-scale squash assignments.
- Branch comparison confirms changes are isolated to the game frontend, multiplayer Worker relay, and QA documents. No production deployment or merge to `main` was performed.

## Eleven individual reviews

1. **Code Inspector — static PASS.** Frontend JavaScript syntax passed; Worker module syntax passed after normalizing Cloudflare module wrappers. Required feature assertions passed.
2. **3D Model Inspector — asset inspection PASS / visual check pending.** The actual GLB has a Mixamo right-hand joint and the crouch/jump clips required by the client. No GLB geometry, rig, skeleton, scale or pivots were changed. The final pose alignment still needs a running 3D scene.
3. **Graphics Master — static review only.** Only material tinting for the two team palettes and animation selection changed. No new geometry, shaders, lighting or post-processing were added. No screenshot-based visual test was performed.
4. **Performance Engineer — static review only.** Outfit material caching remains in place; variants are reduced from eight to two. No new per-frame mesh allocation was introduced. FPS, draw calls, GPU memory and frame time were not measured.
5. **Character Specialist — partial/static PASS.** Full-body Y squashing was removed for bots and remote players. Slide uses the existing crouch-walk clip at a slower rate; jump start/air/land clips are wired. No live check of foot contact, hand placement or animation blending was performed.
6. **Gameplay Tester — not run in browser.** Slide/cooldown and jump physics constants were statically checked. No real match, collision/ceiling test, jump-to-platform test or repeated slide/jump test was played.
7. **Network Engineer — static PASS / two-client test pending.** Client sends slide/jump animation flags and Worker relays the sanitized fields. No two-browser multiplayer session was executed.
8. **Security Auditor — static review only.** The new fields affect cosmetic animation only. Slide relaying requires crouch-height state; jumping is relayed as a boolean. Existing server position checks, weapon allowlist and combat rules remain unchanged. No abuse/penetration test was run.
9. **UI/UX Inspector — scope reviewed.** No menus, HUD labels or controls were changed. Existing slide input remains as-is. No device/responsive manual test was performed.
10. **QA Director — partial.** Source changes are isolated on a feature branch; `main`, Pages and Worker production were not updated. Static checks pass; in-game acceptance tests remain open.
11. **DIABO — adversarial review.** The biggest compromise is that the model has no true slide clip: slowed crouch-walk can still look like a low run rather than a military slide. Also, a 12% higher jump can expose map ceilings or unintended routes. Do not merge until the slide pose is seen in motion and jump/slide are tested against map geometry in a two-client match.

## Acceptance checklist before merge/deploy
- [ ] Confirm FIRE and ASCEND each have one consistent uniform in team matches.
- [ ] Confirm FFA/duel handling is visually acceptable with only two palettes.
- [ ] Watch slide from side and third-person angles; confirm the body no longer compresses or intersects the ground.
- [ ] Confirm slide lasts slightly longer and transitions smoothly back to running.
- [ ] Confirm regular crouch remains visually distinct from sliding.
- [ ] Test jump apex, ceiling collision, landing and repeated jumps on all maps.
- [ ] Test bots and two real clients, including weapon hold, slide, jump and respawn.
- [ ] Measure FPS on the target low-spec laptop.
- [ ] Review screenshots/video before merging or publishing.

## Honest status
Prototype code and static syntax checks are complete. The new uniform/movement behavior has **not** been visually validated in a live browser, tested in a two-client match, deployed to Cloudflare Pages, or published to the official branch.


## Isolated preview
On 2026-12-26, Cloudflare Pages project `wfire` was configured to create preview deployments only for this exact branch (`preview_deployment_setting=custom`; `preview_branch_includes` contains only this branch). Production branch remains `main`; production deploy configuration was not changed. The next push to this branch triggers its isolated preview deployment.
