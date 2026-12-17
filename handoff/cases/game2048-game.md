# Game2048.Game: fails stage 3 (layout), run 50035073900

The sample's whole game screen (upstream OpenSwiftUI-Samples, Game2048/Sources). Five of its six text
nodes match to the pixel; the footer hint does not:

| text                         | oracle (x, y, w, h) px  | Δ            |
|------------------------------|-------------------------|--------------|
| "Swipe or use arrow keys…"   | 285, 2025, 641, 59      | −4, −1, +3, +2 |

Off by 4 px (1.3 pt) in x and 3 px wide: the line is set ~1 pt wider and centred, so it starts ~0.5 pt
early; 2 px taller. Stage 3 bound: 0.5 pt = 1.5 px.
