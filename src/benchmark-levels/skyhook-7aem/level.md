# Skyhook

A 60-second ascent up a space-elevator tether defending a utilitarian climber car from storm-deck weather to an orbital anchor dock. The climb is the whole arc: overcast grey storm clouds, a bright sunlit cloud-deck breakthrough into azure stratosphere, cobalt and indigo mesosphere, star-filled black space with a curved planetary limb below, a descending tether-crawler boss, and a quiet decelerating capture inside the opening station bay.

## Visual language
Utilitarian hard-aerospace hardware in matte ceramic white, gunmetal, Kapton thermal gold, tungsten work lamps, and hazard orange — zero neon. The sky carries the color arc from storm grey through sunlit blue and deep indigo to black orbit, while whipping tether pylons, falling clouds, streaking debris, and the dropping planet limb sell vertical speed. The climber car bow sits at the bottom of the frame with four live hull integrity bars and hazard-orange targeting lasers whenever enemies dive at the car.

## Musical language
128 BPM across 32 bars (60.0s), scored the way the air behaves as altitude rises: wide detuned pads, an atmospheric air bed, full brushed percussion, and shimmering arpeggios down in the troposphere, progressively shedding layers through the stratosphere and mesosphere until only steel-conducted tether thumps remain for the vacuum boss fight and quiet glass docking chimes at station capture. Player locks, fires, hits, and melodic kill lanes quantize to the live transport and shift from airy reverberant chimes down low to crisp dry telemetry pings in vacuum.

## Mechanical signature
A 60-second run with a 4-point climber hull shared between player and car defense, authored ascent-and-docking speed profile, six enemy types spanning weather-riding gliders (`kite`, `squall`), car-diving attackers (`siphon`, `leech`), and vacuum-hardened orbital units (`vane`, armored `sentinel` firing interceptable `bolt` slugs), culminating in **The Derrick** — a colossal tether-crawler with two destructible clamp pods and a two-stage winch core that climbs steadily down the tether to tear the climber apart if not destroyed before contact.

## What to read
- `src/benchmark-levels/skyhook-7aem/index.ts`
- `src/benchmark-levels/skyhook-7aem/timing.ts`
- `src/benchmark-levels/skyhook-7aem/gameplay.ts`
- `src/benchmark-levels/skyhook-7aem/derrick.ts`
- `src/benchmark-levels/skyhook-7aem/audio.ts`
- `src/benchmark-levels/skyhook-7aem/visuals/index.ts`

## Status & notes
Benchmark showcase level (`skyhook-7aem`). Verified via typecheck, build, simulation, occlusion, performance, and gameplay snapshot inspection across all ascent phases.
