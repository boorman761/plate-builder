# Notes for working on Plate Builder

Read README.md for the layout. This file holds what was learned the hard way.

## Who uses it and how
- Phil and his wife. Mainly iPhone: Safari → Plate Builder (Netlify) → share the 3MF to Flash Studio, or send to the printer.
- Printers: Creator 5 Pro (main), plus an AD5X and an Adventurer 5M. No logins, no accounts, ever.
- Netlify deploys cost credits: batch web changes into one deploy. Add-on and desktop changes don't need Netlify.
- Plain English in the UI, sentence case, no jargon.

## Formats and profiles
- Bambu/Orca 3MF: sub-object ids must be globally unique; each placed copy needs its own object and mesh copy (or copies stack when opened).
- Paint (paint_color / mmu_segmentation): hex nibbles reversed, low 2 bits = split sides, output uppercase.
- AD5X / 5M / 5M Pro profiles come from FlashForge/Orca-Flashforge (Application "OrcaSlicer-2.3.0"). The plain Orca ones lack Flashforge's start G-code and sends fail at 34 %.
- Creator 5 / 5 Pro profiles come from OrcaSlicer (Application "BambuStudio-02.06.00.51", metadata tag 2.4.2).
- Keep only the author's overrides (different_settings_to_system[0]) plus layer height; clamp temperatures and layer height to the Flashforge preset's limits.

## Phone slicer (three-slicer, beta)
- Multi-colour slices don't stream: read gcode and layers from the result.
- Blank file_start_gcode (placeholder parse errors). printable_area must be [x, y] pairs. Centre the STL on the plate.
- Creator 5 (a toolhead per colour): flush volumes 0 (purge_in_prime_tower = 0); the engine's real wipe tower prints at ~20 mm/s, so tower moves are raised to 80 mm/s; parked toolheads go to standby (−80 °C) and are heated ~45 s before use (toolheadGcode in app.html).
- **Still broken:** multi-colour Creator 5 prints from the phone slicer make a mess at colour changes (grey blobs/strings). Suspects: no Z lift on the travel to the tower after a toolchange; only 0.8 mm unretract after the printer's own toolchange. Next step: compare with a sliced 3MF exported from Flash Studio Desktop for the same plate. Until then, multi-colour Creator 5 prints go through Flash Studio.

## Personalised names
- Bambu Studio's text tool stores editable text as its own part with `<text_info text=… font_name=… bold=…/>` in model_settings.config. FF.textParts finds it; FF.textFit measures the old name's box (in the part's own coordinates) and how wide a new name can be at that height before running off the body.
- core/text3d.js (opentype.js + clipper-lib + earcut, loaded only when needed) makes each new name: letter height matched by setting the old name in the same font, centred where it was, shrunk evenly if too wide, extruded flat over the old name's depth. Meshes are checked watertight in tests.
- entry.personal = { oid, partId, names, fontKey, geomFor, meshFor }: copies = one per name; build swaps the mesh for copy c and writes the new text and font into text_info, so it stays editable in Bambu Studio. The bed preview and phone slicer use the new names too.
- No text_info (name copied in from another project, e.g. a part called "text_shape"): FF.textParts falls back to a flat part named text/name/label…, with unknown: true and empty text. textAxes works out which of the part's own axes are across/up/depth (Bambu often stores the lettering standing in XZ, rotated flat by the part matrix); textFit and text3d work in those text axes and FF.fromTextAxes maps the new mesh back (flipping triangles if the mapping mirrors). New names fill the old name's height; the user picks a lookalike font. Fixture: tests/fixtures/name-tag-notext.3mf (tests/make_name_tag_notext.js).
- "Add a name" (models with no name part): FF.namePlacement rasterises the object from above; if it has an enclosed opening >12% of its area it's a frame (bauble outline): the name goes in the biggest name-shaped rectangle in that opening (angle searched ±60°), full model thickness, same colour, baseline lowered onto the frame below (drop + 0.6 mm) so it prints joined; joined-up font (Pacifico) by default. Otherwise it goes on the flat top, 78% of the space, raised 1 mm, in a second filament (black or white for contrast). FF.addNamePart adds a real Bambu text part (text_info, part id 9000+oid, mesh in 3D/Objects/plate_builder_name.model; plain STL meshes are moved into a part first) so the normal names flow takes over; refText 'Hd' fixes letter height across names. removeNamePart restores the object. Test: tests/web/ui_addname.js with fixtures from tests/make_addname_fixtures.js.
- Name options (e.nameOpts, "More name options"): size/turn/move, second line (+ size), symbol (heart/star/snowflake/tree/paw from TEXT3D.symbol, before/after/both), backing (letters' outlines grown 1.6 mm, gaps closed, letters standing 0.8 mm above it, painted in the name colour), style for names added on top (raised / flush = later part wins the overlap / cut = negative_part), colours (as designed / one colour / one per name). All geometry comes from TEXT3D.nameMesh; frames use lift so the second line stands on the frame. A line "Emma | 2026 | pink" gives that copy its own second line and colour (colour words or hex); tabs pasted from a spreadsheet become " | ", and "Load a list…" reads CSV/TXT (header row skipped). Name colours are extra filaments appended after the model's own (e.origFils + colours; e.filOf(raw)); per-copy extruder goes through pe.extFor → build (named.extruder), bed preview and phone slicer.
- Extras on any model ("Loops, holes and the back"): FF.addExtraPart(key) adds parts with ids EXTRA[key]+oid (name 9000, loop 9100, hole 9200, magnet 9300, back 9400) in 3D/Objects/plate_builder_extra.model; FF.spots (distance from the edge on the top-view grid) places them: loop at the top centre, hole as high as it fits, magnet pocket at the deepest point from below, back text mirrored and cut 0.6 mm into the bottom. Holes/magnets/back text are negative parts: Flash Studio and Bambu Studio cut them, the phone slicer doesn't. The bed preview draws negative parts that reach the top surface in dark grey.
- Favourites: IndexedDB 'ffpb' v2 store 'favs' (model bytes from e.fileData + scale, nameOpts, fontKey, added, extras). "Use" re-adds the model, re-applies extras and the name, then focuses the names box. Test: tests/web/ui_options.js.
- Fonts: six OFL/Apache fonts in web/fonts; the desktop app can also use the designer's original font if it's installed (window.pbDesktopFont → main reads Windows' font folders), and lists every installed family under "Fonts on this PC" (pb-font-list → pcFonts, keys 'pc:<family>'; also added to the OpenSCAD font suggestions). .ttc collections aren't read.
- Detailed models (the reindeer sweater is 1M triangles) make big files, as every copy carries its own mesh copy (see Formats). The app warns over 40 MB.

## OpenSCAD customiser (Customise card)
- web/openscad/ is openscad-playground 2.4.0's OpenSCAD 2025.03.25 wasm (GPL-2.0+, licence alongside) with its library zips (BOSL2, MCAD…) and fonts.zip; ~16 MB, loaded only when a .scad arrives. scad-worker.js runs one fresh instance per build.
- Options come from `-o x.param` (the MakerWorld/Thingiverse customiser comments). Models export as OFF because only OFF keeps colour(); SCAD.toParts makes one part per colour when each colour is a closed solid, otherwise one painted part. The colour covering most surface is filament 1.
- .scad files and zips holding .scad open in Customise; "Make several" builds one copy per line (e.g. names). On the PC, fonts a model names are fetched from Windows (pbDesktopFont) and the build reruns.
- The app sets data-pb-zips, so add-on ≥2.2 leaves zips for the app to open; older add-ons still unpack them.

## Sizes
- autoFit (in computeLayout): a model bigger than the bed (12 mm margin, turning allowed if "rotate" is on) or taller than the printer is shrunk to the largest whole % that fits (e.autoScaled), and goes back to 100% on a bigger printer. A size picked by hand (e.scaleManual) is never changed. Test: tests/web/ui_fit.js.

## Printer API (Flashforge, port 8898)
- POST /detail {serialNumber, checkCode} → status, name, matlStationInfo.slotInfos.
- POST /uploadGcode multipart (gcodeFile) with headers serialNumber, checkCode, fileSize, printNow, levelingBeforePrint, flowCalibration, timeLapseVideo, useMatlStation, gcodeToolCnt, materialMappings (base64 JSON of {toolId, slotId, materialName, toolMaterialColor, slotMaterialColor}); no firstLayerInspection header for Creator 5. Mappings only apply to .3mf uploads on Creator 5.
- The check code is on the printer: ⚙ → Network → LAN Only.

## iPhone limits
- Web pages can't reach the printer, open MakerWorld in a frame (it blocks it), or intercept downloads. The Userscripts add-on does what's possible: a button on model sites, printer requests, zips.
- Safari only opens a new tab straight after a tap, so the add-on asks for one more tap ("Open in Plate Builder").
- Creative Fabrica, MyMiniFactory and Thangs download through their own scripts: download normally, then pick the zip in Add files.
- Find models has a "Search every model site" box: opens yeggi (m.yeggi.com/q/<words+joined>/), a search engine that only links out to the source sites. PrintPal (printpal.io/3dgenerator, AI photo-to-3D free with an account; text-to-3D needs its Pro plan; STL/OBJ out) is listed and matched with the generic link catcher only; on the PC its downloads arrive through the Downloads watcher.
- VoxelShare (Flashforge's model site, voxelshare.com, a Nuxt app) is matched but only has the generic link catcher: our web tools are refused by its robots.txt, so it hasn't been studied. Don't scrape it from this session; work from Phil's screenshots or his own browser. On the PC, Find models and the Downloads watcher catch its downloads whatever it does.

## Desktop app
- Serves dist/web over app://plate-builder so module workers and WebAssembly work.
- Site links on the main page open in Phil's normal browser (Chrome, with the Chrome button) by default; Find models → "Open model sites from the main page in your browser" (settings.sitesInBrowser) turns that off. The File/Find models menu always uses the built-in window.
- The Find models window uses a persistent session ('persist:sites'); downloads of 3MF/STL/OBJ/zip go straight onto the plate.
- Watches the Downloads folder for new model files (File menu toggle).
- Phil doesn't want direct printer sending on the desktop: Flash Studio slices and sends. The main button is "Open in Flash Studio": it saves the plate to Documents\Plate Builder and launches Flash Studio with it (found in Program Files / LocalAppData\Programs, or chosen once via File → Choose Flash Studio…). Slice and Read-from-printer are hidden (html[data-pb-desktop]).
- With the printer set to "Bambu (keep original settings)" the button becomes "Open in Bambu Studio" and launches Bambu Studio instead (File → Choose Bambu Studio… if it isn't found). The preload tells main which slicer via the 'pb-target' message.
- Updates: electron-updater checks GitHub releases at start-up and every 4 hours, downloads in the background and offers a restart. Help → Check for updates installs straight away without asking (silent NSIS install, then the app reopens). To ship a new version, bump "version" in desktop/package.json (and package-lock.json) and push to main: the workflow publishes release v<version> with the installer and latest.yml. This session can't push tags or create releases itself; the workflow does it. The repo must be public for the app to read releases.
- Chrome button: chrome/ is a Chrome/Edge extension (loaded unpacked from the app's resources\chrome-extension folder; Help → Add the Chrome button…). Its content scripts are jszip + glue.js + the same built add-on (sites.js), so every site works as in Safari. glue.js gives the add-on a downloader through the extension's background (GM shim) and sets self.pbSendToApp, which sites.js handOver uses instead of the web app. background.js posts files to the desktop app's inbox on 127.0.0.1:47811 (/ping, /add?name=, /show); the inbox takes files only from chrome-extension:// origins. The extension updates with the desktop app (Chrome reloads unpacked extensions on restart).
- The printer bridge code is still loaded (shared with the add-on); its requests are limited to private addresses on port 8898.
