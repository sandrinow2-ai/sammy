# AETHER ULTRA — Real-World 4K Flight

An ultra-high-resolution arcade flight game that flies over **real coastlines** from
Natural Earth 1:10m geography, with a **live sun position** and **live local time** at
each destination.

```
npm install
npm run dev      # http://localhost:5173
npm run build    # production bundle in dist/
```

## Take-off and landing

You start **parked at the runway threshold** of the destination's real airport.

1. Hold **W** to spool up — the jet accelerates at about 0.35 g.
2. Keep it straight with **← →** (nose-wheel steering) / **Q E** (rudder).
3. At **250 km/h (135 kt)** hold **↑** to rotate; at ~8° nose-up it flies itself off.
4. Gear and flaps retract automatically above 90 m. **G** forces the gear up/down.

To land: line up with the runway (green dashed centreline on the minimap, bearing on the
HUD), keep 220–280 km/h, approach with a shallow descent, then **Space** for wheel brakes
after touchdown. Touch down wings-level under **9.5 m/s** sink and the jet rolls out and
stops; land in the grass or hit at a steep angle and you will crash. Gear-up landings
end badly, as they should.

| Airport | ICAO | Runway | Length |
| --- | --- | --- | --- |
| San Francisco Intl | KSFO | 28L | 3,618 m |
| John F. Kennedy Intl | KJFK | 04L | 3,682 m |
| Sydney Kingsford Smith | YSSY | 34L | 3,962 m |
| Santos Dumont, Rio | SBRJ | 20L | 1,750 m |
| Cape Town Intl | FACT | 19 | 3,200 m |

Each runway is drawn with real markings (threshold bars, aiming points, touch-down zone
markers, designators), edge and centreline lights, PAPI, windsock, taxiway, apron,
control tower, hangars and terminal, sitting on a graded flat pad cut into the terrain.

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
| ↑ / ↓ | Pitch — rotate, climb, dive |
| ← / → | Roll and turn; nose-wheel steering on the ground |
| W / S | Throttle up / down |
| Shift | Afterburner boost |
| Space | Wheel brakes on the ground, speedbrake in the air |
| G | Force landing gear up / down |
| Q / E | Rudder yaw |
| C | Cycle camera (chase, cockpit, wing, cinematic) |
| T | Cycle time of day (golden hour, live, noon, night) |
| L | Toggle flight assist |
| M | Large real-coastline map |
| R | Back to the runway threshold |
| V | Mute engine audio |
| + / − | Change render resolution |
| Esc | Pause menu |

Flight assist keeps the wings level and the nose straight when you let go, so the jet is
easy to fly with arrow keys alone.

## Notes

Sun elevation/azimuth are computed with the NOAA low-precision solar algorithm from your
real clock, so choosing *Live (real)* shows the destination in its actual daylight —
including stars over Cape Town at 3 a.m. Local times use the destination's IANA timezone.
