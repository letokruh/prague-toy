# Decisions

Newest last. Each entry: what, why, and what would change it.

## Day 1 (2026-10-18)

1. **Scaffold: Vite 8, TypeScript 7, three r186, no framework, no state library.** `three/webgpu` gives `WebGPURenderer`, which picks WebGPU and falls back to WebGL2 by itself. A Vite alias maps bare `three` to `three/webgpu` so the addons (MapControls, RoundedBoxGeometry, BufferGeometryUtils) do not pull in a second copy of three.
2. **Board data: IPR "Bloky" (`URK_CUR_URK_BLOKY_P`) for the blocks, IPR "Voda spojitá" (`URK_CUR_URK_SS_VODASPOJITA_P`) for the Vltava and Čertovka, and IPR "Náměstí, návsi, prostranství" (`URK_CUR_URK_SS_NAMESTI_P`) for the squares.** All three are CC BY in the DCAT feed (`opendata.geoportalpraha.cz/api/feed/dcat-ap/2.1.1.json`) and are queried by bbox from IPR's ArcGIS FeatureServers as GeoJSON. Blocks beat building footprints for a Townscaper toy, because the block is the unit a child fills. The CityGML fallback was not needed. The IPR step took about 25 minutes, well under the half-day kill line.
3. **Charles Bridge outline and tower positions come from OSM** (way 119016167; towers 839278890 and 839278891), because no IPR 2D bridge layer exists in the feed and the IPR 3D bridges model is CityGML. Cost: ODbL attribution. The in-game credit reads "data base © IPR Praha · Karlův most © OpenStreetMap". The raw Overpass response is committed at `data/osm_bridge.json`.
4. **Projection: local equirectangular metres around the middle of Charles Bridge (50.0866 N, 14.4108 E).** Over 1.7 km the error is under 0.1 %. Play rect: x −700…960 m, y −430…420 m. It covers Malostranské náměstí, Kampa and Čertovka, the bridge, and Old Town Square with room around it.
5. **Board format: `public/board.json`, 45 KB, holding decimetre integers.** It has 112 blocks, the water, land (play rect minus water), 29 squares (two named by containment of a known point), the bridge outline and landmarks. Blocks have water and squares subtracted as a guard, even though IPR blocks already avoid them.
6. **Self-test (`npm test`)** asserts founder cases 1–5 on the data: the river runs N–S between the two squares, the bridge spans the water to both towers, Kampa is land with Čertovka west of it, the squares are open, and no block sample point lies in water or a square. `scripts/test-lots.ts` asserts that every lot corner of all 4,849 lots lies inside its block and outside water and squares, and it unit-tests the growth rules.
7. **Lots: a 9 m grid aligned to each block's longest edge.** A lot is kept only when its corners and edge midpoints sit ≥ 0.3 m inside the block and its centre is within 20 m of the block edge. Houses therefore line the streets and the courtyards stay open, as in the real blocks.
8. **Growth rules (pure, in `src/lots.ts`):**
   - A tap on an empty lot makes a 1-floor gabled house.
   - Each further tap adds a floor, up to 5.
   - A house with 4+ floors standing 2+ floors above every neighbour becomes a tower with a spire. This was 3+ at first, but random play then gave a forest of spires.
   - An empty gap between two houses of 2+ floors becomes an arch house.
   - The roof ridge follows the axis that has neighbours.
9. **World as shaders (TSL, so one source runs on WebGPU and WebGL2):**
   - The sky is an analytic gradient with a sun glow and disc. The fog colour equals the horizon colour.
   - The Vltava is a flat mesh. Its four Gerstner slope terms plus flow noise are evaluated per fragment, with a fresnel sky reflection and a sun glint, and no vertex displacement. This keeps the cost near zero on phones.
   - The sun is low and warm (azimuth 245°, 22° up) with a 2048 PCF-soft shadow map that follows the camera target. A hemisphere light gives warm/cool fill.
10. **Clay look v1:**
    - Matte standard material (roughness 0.92), mottled with world-space noise.
    - Warm fresnel rim as a cheap subsurface tint, and height-based contact darkening on houses in place of SSAO.
    - Rounded boxes and bevelled extrusions everywhere.
    - Blocks are raised cardboard plinths, streets a darker cardboard slab with rounded river banks, squares pale paper.
11. **Controls: three's MapControls.** One finger pans, two fingers zoom and rotate, the tilt is clamped, and the target is clamped to the board. A tap is a press shorter than 450 ms that moves less than 10 px. Taps on streets, squares or water do nothing; the tap must land on a block within 14 m of a lot.
12. **Portrait camera: 55° vertical FOV in portrait (42° in landscape), and the opening view looks west from Old Town across the bridge to Malá Strana.** A view from the south made the river fill a 390 px wide screen. A small compass ("S" = sever) helps keep the bearings.
13. **Houses are one merged mesh each, with vertex colours and a shared material.** 1,661 houses ran at 60 fps headless (Mac GPU, WebGPU). On a phone the draw-call count is the risk. A BatchedMesh is the upgrade path if Pavol's iPhone drops below 30 fps.
14. **Critic round 1 (Opus, read-only) found 3 code bugs.**
    - About 38% of roofs came out white: a signed `>>` on the FNV hash gave negative palette indices. The fix is `pick()` in `lots.ts` with `>>>`, and a test that every lot resolves to a palette entry.
    - The bridge view was clamped by `maxPolarAngle`. `setView` now logs an error when clamped, and the shots script fails on any page error.
    - The deck was a straight box between the towers while the real bridge bends. It is now a 10 m strip along the OSM pedestrian centreline, and the board self-test asserts it lies inside the outline.
15. **Readability for a child.**
    - Empty lots show clay dimples.
    - Streets are darker than the plinths.
    - The start view is closer, and `shots.mjs` fails if adjacent lots are under 28 CSS px apart (now 29.9).
    - Only real pointer taps hide the hint.
    - Doors face the street.
    - The compass is a red/cream needle with no letter, because "S" means north in Czech and south in English.
16. **Spires need 5 floors, a neighbour, and 2+ floors over every neighbour.** They are verdigris (#6f9a86), like Prague's copper roofs, instead of near-black slate.
17. **Water:** the wave domain is warped by low-frequency noise, so the 9 m and 5 m waves don't read as parallel stripes. Waves shorter than 4 m fade beyond 80–350 m to avoid moiré. **Squares:** Worley cobbles.
18. **Taste calls for Pavol, left as IPR has them:**
    - Kampa park is an IPR block, so it takes houses.
    - The empty-lot dimples may read as holes.
    - The bridge towers are placeholder boxes until the day-2 kit.
19. **Not done on day 1:**
    - No phone fps yet; headless Chromium is vsync-capped at 60 on a Mac GPU, so its number is not a phone number.
    - No sound.
    - No undo or long-press demolish.
    - No BatchedMesh.
    - The Castle and Petřín are off-board (Petřín has no IPR blocks, so it renders as bare street-coloured ground).
20. **Critic round 3:**
    - No founder case failed.
    - Applied: stronger cobbles (Worley 1.2 / 0.28) and faint noise cloud bands in the sky.
    - The critic's bridge-view numbers clipped the foreground twice. The view is now set from geometry: on the bridge axis, 120 m behind the Old Town Bridge Tower, 70 m up, aimed 220 m along the bridge.
    - The critic's verdict: it reads as a warm painted toy diorama on cardboard, no longer plastic or grey boxes. At phone distance the houses still look like smooth vinyl, so the handmade feel has to come from the day-2 Blender kit (irregular edges, thumbprints).
21. **Build:** first load is 1.01 MB raw, about 280 KB gzipped (JS 962 KB / 261 KB gz, board 46 KB / 19 KB gz, HTML 2 KB). That is far under the 5 MB kill line.
22. **Deploy:** Cloudflare Pages project `prague-toy` was created with production branch `main`, which has no deployment. The day-1 build went to branch `day1`, which is a preview. `shots.mjs` passes against the deployed URL. Production stays empty until Pavol says otherwise.
23. **Public repo, perf and looks pass (13 Dec 2026).** Pavol asked for a public repo and a pass on smoothness and looks.
    - Houses are drawn as one merged mesh per block (107) instead of one mesh per house: a seeded town went from about 3,400 draw calls (houses plus their shadow pass) to 146. A growing house is its own mesh until its animation ends.
    - Windows and doors are plain boxes: the rounded ones had 9x the vertices for a 1 m part. Town triangles fell to about 0.9 M.
    - The shadow map is redrawn only when houses change or the view moves 40 m, not every frame.
    - Dynamic resolution: below 45 fps the pixel ratio steps down by 0.25, to 1x at least.
    - Looks: squash-and-stretch when a house grows, brick chimneys on 3 in 5 gable roofs, a soft warm vignette.
    - Measured on the mini (WebGPU, `__toy.bench()`): town frame 2.4 → 1.7 ms, a tap 1.9 → 1.0 ms. Headless Chromium on the mini caps rAF at 16 fps even on a blank page, so its fps is no measure. The phone number is still unmeasured.
