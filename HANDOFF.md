# Handover: cloud session → Claude Code on Phil's PC (19 Dec 2026)

Read CLAUDE.md first. This file is what was in flight when work moved to Claude Code on the PC.
Phil wants replies short and ADHD-friendly: answer/action first, easy to scan.

## Next step (what "CARRY ON" means)
Snowman family (item 1): version 2 built 19 Dec (hanger loop, names inside the brims, rounded 2026). Phil OK'd it; opened in Flash Studio for him to slice and print.
- If he's happy: add `designs/snowman-family-2026.3mf` to Plate Builder (plate-builder connector, add_model), printer Creator 5 Pro, filaments 1 white, 2 green, 3 red, 4 black, then open in Flash Studio.
- If he wants changes: open `designs/snowman-family-2026.blend`. Objects L_<layer> are the finished colour pieces (already cut so they don't overlap). Rebuilding is quicker than editing: see "How it was built" below.

## Where things are on the PC
- This repo: `C:\Users\Spare\Projects\plate-builder` (cloned from github.com/boorman761/plate-builder, push to main to release; see CLAUDE.md → Updates).
- Plate Builder desktop app: 0.9.3 installed (finds the Microsoft Store OrcaSlicer).
- OrcaSlicer 2.5.4 from the Microsoft Store, with the OrcaSlicer MCP plugin 0.2.6 (stock plugin: can read/change settings and read slices; can't load models or slice). Printer preset: Flashforge Creator 5 Pro 0.4 nozzle, print 0.20mm Standard @FF C5, 4 × Generic PLA @FF C5P, Textured PEI plate. Phil changed purge volumes and wipe tower settings himself: don't undo them without asking.
- Blender 5.3.1 in `C:\Program Files\Blender Foundation\Blender 5.3`, with the BlenderMCP add-on (ahujasid/blender-mcp, saved as `blender_mcp_addon`) enabled. Blender starts the BlenderMCP server by itself 2 s after opening (startup script %APPDATA%\Blender Foundation\Blender\5.3\scripts\startup\claude_autostart.py, added with Phil's OK). If the blender tools still can't connect, open Blender; failing that, run bpy.ops.blendermcp.start_server() in its Python console.
- Connectors for Claude Code (user scope): `blender` (uvx blender-mcp) and `plate-builder` (node claude/server/index.js). The Claude app has them too (claude_desktop_config.json, backup beside it) plus the Plate Builder and OrcaSlicer .mcpb extensions.

## In flight
1. **Snowman family decoration, redo in Blender.** Phil sent a photo of the classic snowman-family ornament (4 snowman heads in Santa hats, names on the hat brims, big glittery green year, cloud base with "The … Family") and wants it for **Phil, Tracy, Ben, Rhys**, "The Boorman Family", 2026. First attempt `designs/snowman-family-2026.scad` was too flat: Phil said "that's terrible, the faces need to be more 3D, the eyes more detailed". Plan:
   - Domed heads, coal eyes with a white highlight, carrot nose (red: the Creator 5 Pro has 4 heads, so colours are white, green, red, black), rosy cheeks in red, puffy hats with a fur brim and pom-pom, names in black on the brim (flat top on the brim for the text), green year, white cloud base with the family name in black.
   - Flat back, ~100 mm wide, printable without supports.
   - Export one object per colour, render a preview for Phil first, then bring it into Plate Builder as one multi-colour model (3MF with one part per colour) and open it in Flash Studio (multi-colour Creator 5 Pro prints go through Flash Studio, see CLAUDE.md).
2. `designs/family-tree-ornament.scad`: earlier flat family tree (names per tier, star loop, banner). Phil moved on to the snowman one; keep it.
3. Santa head bauble with "Phil" (Downloads\Santa_70mm_name.3mf, names set via Plate Builder): opening in OrcaSlicer was being tested. OrcaSlicer also had a stray "Disc" object (128 mm × 1 mm) on its plate; ask Phil before removing it.

## How the snowman was built (lessons)
- `designs/snowman_build.py` rebuilds it in Blender: build(), union_layers(), cut_layers(), finish(json), each as its own call (long booleans time out at 180 s), then core.js projectFromMeshes makes the 3MF.
- Cut with untouched copies of higher layers, and only clip the back flat at the very end: coplanar or already-cut cutters leave broken meshes.
- Rounded 2026: stacked inset layers merged by voxel remesh (boolean union and curve bevel both left holes).

- If the hanger hole comes out filled or the loop mesh is broken: remake ring+stem, union, subtract L_hat/L_brim/L_black/L_face, then clip z>=0 (don't use holes_fill on it).

## Known gaps worth fixing
- The Downloads watcher adds a file a second time when the Claude connector also adds it (seen with the .scad files).
- In OpenSCAD models, fonts not in the wasm's fonts.zip (e.g. Segoe Script) didn't get fetched from Windows when added through the connector; the names fell back to a plain font.
- "Use my saved slicer settings" lists an AD5M preset while the printer is the Creator 5 Pro (harmless, but confusing in plate_status).
