# Real facade colors

Buildings come out with a color picked from the usual ones. To give them their own, someone (you, or a model that can see images) has to look at their photos.

1. `uv run --project generator generator/route.py facades <ride>` downloads the Catastro photo of each house along the route and builds contact sheets of 70 photos in `data/facade-sheets/pending/`. **It asks for the houses one by one, so the list of requests shows where the route goes.**
2. For each sheet `NN.jpg`, write `NN.txt` with one line per photo: `number material color ground-floor traits`.
3. `uv run --project generator generator/route.py save-facades` checks the lines and keeps them. If one is missing or a code does not exist, it says so and saves nothing.
4. Create the route again.

Read the main house of each photo, the centered one. Correct the light: white in the shade is still white. If there is no building, write `x`. Do not guess.

| Field | Codes |
|---|---|
| Material | `r` render, `l` brick, `p` stone, `c` sheet metal, `x` no building |
| Color | `bl` white, `cr` cream, `be` beige, `gc` light grey, `gr` grey, `go` dark grey, `am` yellow, `oc` ochre, `na` orange, `sa` salmon, `ro` pink, `rj` red, `gt` maroon, `ma` brown, `vc` light green, `vo` green, `az` light blue, `ao` blue, `mo` purple |
| Color, only brick | `lr` red, `ln` orange, `lt` tan, `lm` dark brown |
| Color, only stone | `pi` |
| Ground floor | Its color if it is clearly different, or `-` |
| Traits, together, or `-` | `g` glazed balcony, `b` balconies with railings, `k` wooden gallery, `t` shop, `v` old or abandoned, `o` dark or wooden windows, `w` white frames or shutters, `z` light bands between floors |

Example: `42 r vo pi w` is a green rendered house with a stone ground floor and white shutters.
