# Lumen-Glass-Theme
Lumen Glass Theme for LastWave Desktop
Apple **Liquid Glass** × **Material You** × **Pixel OS** theme for LastWave Desktop — a ground-up rebuild of the Aura theme around the liquid-glass design language.

<img width="2560" height="1600" alt="preview" src="https://github.com/user-attachments/assets/fbeb1ee0-3544-43bf-8a6b-de139dd7db5a" />

## Install

1. In LastWave open **Settings → Plugins → Install Local Plugin**.
2. Choose **Choose Folder** and pick this `lumen-glass-theme` folder (the one containing `manifest.json`).
3. Click **Install & Activate**.

Needs LastWave 3.0.0 or newer.

## What it looks like

- **Startup splash** — on launch, the Lumen Glass mark springs in on a floating glass card over the active finish's colour field, with pulsing EQ bars, then dissolves into the app (skipped under Reduced Motion or Performance Mode).
- **Liquid Glass material** — deep `blur + saturate + contrast` lenses with convex perimeter highlights, chromatic inner rims and spring-physics hover states on every panel, the dock and both players.
- **Pointer-reactive specular sheen** — a soft light spot follows your cursor across the whole window, like glass catching a real light source.
- **Ambient orbs** — two slow, blurred colour fields floating behind the app, tinted by the current finish (toggle with **Alt+O**).
- **Clear ↔ Tint slider** — one dial on the Lumen Lens deck that morphs every glass surface from near-invisible (16) to frosted tinted (74), just like iOS 26's material control.

## Canvas shell (new in 1.0.0)

A translation layer that re-presents LastWave's real UI as the Liquid Glass canvas design. Nothing is replaced: the app keeps its own navigation, search, queue and synced lyrics. The theme restyles the live shell through LastWave's tokens and `data-lw` hooks (the same approach Better UI uses), and adds only the few pieces CSS can't make. The app's hairline divider lines are switched off in this mode — the floating panes carry their own rims.

| Real LastWave region | Becomes |
| --- | --- |
| Title bar | Floating glass capsule toolbar, pill search, live signal-path pill (codec · bit depth / sample rate, opens Output) and a Clear↔Tint slider |
| Side rail | Capsule pane with brand block, Discover / Your Vault / Offline / Plugins labels and an "Up next" card |
| Home | Hero card (squircle art, Play/Pause, Lyrics) and a Signal path tile, filled from the playing track; sections become tonal cards |
| Queue / EQ / Output panels | Floating glass drawer inspector |
| Player bar | Floating dock capsule with a vinyl-style spinning cover and gradient scrubber |

Press **Alt+K** (or the layers button in the player bar) for the Control Center, where **Canvas layout** switches the whole layer off to return to classic Lumen Glass. The setting is remembered.

## Finishes (Material You seed hues)

Burgundy, Glacier, Cosmic Orange, Night Sky, Sage, Lavender, Light Gold — plus **Adaptive**, which extracts a seed hue from the current cover art and retints the entire UI in real time. Pick one from the pill bar on the Lumen Lens deck (the active pill morphs between finishes with a Blender-style metaball goo animation), the colour dots on the Mini-Player card, or press **Alt+S** to cycle.

## Lumen Lens deck

A floating Liquid Glass player with squircle cover art (float-pulse while playing), live spectrum, precision scrubber, transport and like button.

| Action | How |
| --- | --- |
| Move | Drag the header. It snaps to the left edge. |
| Resize | Drag the bottom-right corner. |
| Show / hide | **Alt+L**, the ✕ button, or the sparkle button in the player bar |
| Toggle orbs | **Alt+O** or the ◍ button |
| Control Center / Canvas layout | **Alt+K** |
| Cycle finishes | **Alt+S** or the metaball pill bar |
| Glass clarity | The Clear ↔ Tint slider |

The deck hides itself while the Mini Player is open, and docks into a compact strip in very small windows. Shortcuts are ignored while you are typing in a text field.

## Mini Player bar

When the Mini Player window opens, Lumen Glass replaces its contents with a wide Liquid Glass bar that **is** the window — squircle artwork on the left; title, artist, a scrubber with the time on each side of it, and a shuffle · previous · play/pause · next · repeat transport spread across the right. ⤢ docks back to the full app and ✕ closes the Mini Player (subtle buttons in the top-right corner).

- The bar is square-edged and opaque, so it fills the Mini Player window exactly and nothing behind the window shows through. It re-flows to any window size: portrait windows stack the artwork above the info column, narrow windows drop the artwork, short windows tighten the rows. Nothing clips.
- Shuffle and repeat light up when the app reports them.
- Grab the bar anywhere that is not a button to move the window.
- To pick a size, resize the window or set **Settings → Playback → Mini Player Style**. If the theme script fails to mount, the app's native mini player stays visible as a fallback.

## Notes

- Finish selection and deck position persist across restarts.
- Reduced Motion disables animation; Performance Mode pauses ambient effects and the visualiser.
- Adaptive colour sampling falls back to the track accent when artwork cannot be sampled.
- Native menus and popovers use the active finish palette; palette notifications stay clear of the player controls.

## Uninstall

1. In LastWave open **Settings → Plugins**.
2. Find **Lumen Glass** and click **Remove / Uninstall**.
3. The theme cleans up after itself on unload: injected UI is removed, app tokens are restored and window decorations are put back, so a restart is enough to return to stock LastWave.

## Troubleshooting

- **Shortcuts (Alt+L / Alt+S / Alt+O / Alt+K) do nothing** — they are ignored while you are typing in a text field. Click somewhere outside the field first.
- **The Lumen Lens deck did not appear** — press **Alt+L** to toggle it, or use the sparkle button in the player bar.
- **Mini Player looks unchanged** — the app's native mini player stays visible as a fallback if the theme script can't mount; reload the theme from Settings → Plugins.
- **Colours don't match the cover art in Adaptive** — artwork without a readable seed colour falls back to the track's accent colour.

