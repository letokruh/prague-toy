# Praha z hlíny (Prague toy)

A small three.js toy: tap a block of real Prague and a clay house grows. Tap again for storeys, gables and spires.
The board is the street grid of Old Town and Malá Strana, with the Vltava and Charles Bridge where they are.

```
npm install
npm run dev        # http://localhost:5173
npm test           # board + growth-rule self-tests
npm run shots      # phone screenshots and checks (needs `npm run dev` running)
```

Add `?webgl` to the URL to test the WebGL2 fallback.

## Data

- Blocks, streets, squares and water: **data base © IPR Praha**, CC BY 4.0.
- Charles Bridge outline and deck: © OpenStreetMap contributors, ODbL.

Both credits are shown in the game.
