"""Fake license plates for the cars: they contain a vowel, which Spanish plates never use, so they belong to nobody.

uv run --with pillow python app/tools/coches_placas.py <folder>
"""

import sys
from PIL import Image, ImageDraw, ImageFont

for name, text in dict(
    supermini="4821 LAE",
    three_door="7350 COA",
    small="1964 BIA",
    hatchback="3078 GOE",
    sedan="6412 MUA",
    suv="9035 KEO",
    wagon="2587 DAU",
    minivan="5146 FEI",
    van="8203 JOA",
).items():
    a = Image.new("RGB", (520, 110), (232, 232, 226))
    d = ImageDraw.Draw(a)
    d.rectangle((0, 0, 519, 109), outline=(30, 30, 32), width=4)
    d.rectangle((4, 4, 46, 105), fill=(20, 60, 150))
    f = ImageFont.truetype("/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf", 108)
    w = d.textlength(text, f)
    d.text((283 - w / 2, 62), text, fill=(24, 24, 26), font=f, anchor="lm")
    d.text(
        (25, 82), "E", fill="white", font=ImageFont.truetype("/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf", 34), anchor="mm"
    )
    a.save(f"{sys.argv[1]}/placa_{name}.png")
