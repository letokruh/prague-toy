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
