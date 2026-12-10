# AETHER ULTRA — Real-World 4K Flight

An ultra-high-resolution arcade flight game that flies over **real coastlines** from
Natural Earth 1:10m geography, with a **live sun position** and **live local time** at
each destination.

```
npm install
npm run dev      # http://localhost:5173
npm run build    # production bundle in dist/
```

## Destinations

| Location | Real geography used | Landmarks placed at real coordinates |
| --- | --- | --- |
| San Francisco Bay | Marin headlands, SF peninsula, bay islands | Golden Gate Bridge (1,627 m span), SF skyline, Alcatraz |
| New York City | Manhattan, Hudson / East River, Upper Bay | One World Trade, Empire State, Chrysler, Manhattan skyline, Statue of Liberty, Brooklyn Bridge |
| Sydney Harbour | Sydney basin, harbour, Pacific coast | Harbour Bridge (503 m steel arch), Opera House, CBD, Sydney Tower |
| Rio de Janeiro | Guanabara Bay, Atlantic beaches, coastal range | Christ the Redeemer on Corcovado, Sugarloaf, Centro |
| Cape Town | Atlantic seaboard, Cape Peninsula | Table Mountain plateau, CBD, Cape Point lighthouse |

## Graphics

* Coastlines rasterised from `world-atlas` (Natural Earth 10m) into a 2048² land mask,
  then converted to a 768² heightfield with noise-based hills, ridges and seabed.
* Custom GLSL ocean: procedural wave normals, Fresnel sky reflection, sun glitter,
  shore foam driven by the same mask, distance haze.
* Custom sky dome: NOAA solar position → physically-tinted gradient, sun disc, moon,
  twinkling stars, drifting cirrus.
* ACES filmic tone mapping, UnrealBloom, filmic grade + vignette pass, SMAA.
* Render buffer selectable up to **3840 × 2160** (Ultra 4K) independent of window size.

## Controls

| Key | Action |
| --- | --- |
| ↑ / ↓ | Pitch (climb / dive) |
| ← / → | Roll — banks into a coordinated turn |
| W / S | Throttle up / down |
| Shift | Afterburner boost |
| Q / E | Rudder yaw |
| C | Cycle camera (chase, cockpit, wing, cinematic) |
| T | Cycle time of day (golden hour, live, noon, night) |
| L | Toggle flight assist |
| M | Large real-coastline map |
| R | Respawn |
| V | Mute engine audio |
| + / − | Change render resolution |
| Esc | Pause menu |

Flight assist keeps the wings level and the nose straight when you let go, so the jet is
easy to fly with arrow keys alone.

## Notes

Sun elevation/azimuth are computed with the NOAA low-precision solar algorithm from your
real clock, so choosing *Live (real)* shows the destination in its actual daylight —
including stars over Cape Town at 3 a.m. Local times use the destination's IANA timezone.
