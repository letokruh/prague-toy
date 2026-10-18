# Prague toy: charter

**Pavol's ask (2026-10-18):** "plan creating a 3d game using blender mcp, a game engine, something else … based in Prague". Answers: `1c 2a 3a 4b 5b 6b 7a 8b`.

**Reading of the answers:**
- A Townscaper-style toy where you build Prague (1c). It is played together with his daughters in short sessions (2a), from a link in the phone browser (3a).
- Clay and cardboard look, handmade in the Amanita/Phonopolis style (4b).
- The board is the real street grid from IPR Praha open data (5b). You fill the real blocks of Old Town and Malá Strana with clay houses. The Vltava and Charles Bridge sit where they are in reality.
- A 4-week vertical slice (6b) at $0 (7a).
- The water, sky, fog and light are shaders, using the 55 KB sea technique (8b).

**Success for the slice:**
- On Pavol's phone, a child taps a block and a clay house grows; tapping again adds storeys, gables and towers.
- The play area is one district along the river, with about 20 minutes of things to do.
- At least 30 fps on his iPhone. First load is 5 MB or less.
- Text is minimal, in Czech and English.

**Stack:** three.js, TypeScript and Vite (WebGPURenderer with WebGL2 fallback). Blender MCP builds the module kit. Playwright screenshots feed a critic. Hosting is Cloudflare Pages.

**Constraints:**
- $0. Assets are CC0 or made by us. IPR data is CC BY 4.0 and needs the credit "data base © IPR Praha" in the game. OSM is ODbL and needs attribution if used.
- Max subscription only, no API spend.
- Nothing outward-facing without Pavol: no posts, no email to IPR, no public link shared.
- Not plan B: this is family craft.

**Kill criteria:**
- Under 30 fps on Pavol's phone in the river scene, or a first load over 5 MB. Cut the water and lighting budget; if it is still too slow, reconsider the web route.
- Turning IPR data into a playable block grid takes more than half a day. Fall back to OSM building footprints.
- The clay look reads as plastic or grey boxes to Pavol after 3 passes. Re-scope the art with him.
- The spike uses more than 25% of the weekly Max limit.

**Cadence:**
- Every choice goes into `DECISIONS.md`.
- One taste review per week, as a link plus a contact sheet.
- Push notification at gates only.
- `FOUNDER-CASES.md` holds the geography checks every build must pass.
