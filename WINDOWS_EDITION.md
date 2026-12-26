# W FIRE ASCEND — Windows Edition

This branch contains the isolated Tauri 2 desktop wrapper for the existing game.

## Source layout

- `W_FIRE_ASCEND/`: existing HTML, CSS, JavaScript, Three.js files and game assets.
- `src-tauri/`: Tauri 2 Rust host and Windows installer configuration.
- `.github/workflows/windows-desktop.yml`: cloud build workflow.

The Tauri frontend is configured to load the existing game directory directly. The browser edition and Cloudflare multiplayer service are not changed by this desktop wrapper.

## Build

The GitHub Actions workflow builds a Windows NSIS `.exe` installer on a hosted Windows runner. It can be started manually from the Actions tab or by pushing changes to this desktop branch.

The generated installer is uploaded as the workflow artifact:

`w-fire-ascend-windows-installer`

## Important validation still required

A successful package build is only the first milestone. The resulting application must be tested on Windows for startup, local asset paths, WebView2, pointer lock, audio, fullscreen, login, WebSocket multiplayer, and memory/FPS before it is considered ready for distribution.


## Approved branded installer

The branch `desktop/installer-brand-refresh-2026-12-26` adds the approved W FIRE ASCEND first screen to the Tauri 2 NSIS installer. The uploaded logo source is kept unchanged at `src-tauri/installer-assets/official-logo.webp`. The build pipeline creates only proportional display/icon copies and NSIS bitmap formats; it does not redraw or recolor the logo. The first screen requires acceptance of the terms and provides an optional desktop shortcut checkbox.
