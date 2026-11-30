#!/usr/bin/env python3
"""Generate Hub AC-Plant launcher, adaptive and splash artwork from the project favicon.

The web app serves its icon inline as a data-URI favicon:

  <svg viewBox='0 0 48 48'>
    <rect width='48' height='48' rx='11' fill='#d97706'/>
    <g fill='none' stroke='#fff' stroke-linecap='round' stroke-linejoin='round'>
      <circle cx='24' cy='24' r='12.5' stroke-width='2.8'/>
      <path d='M13 24q1.6-5 3.1-.2t3.1.2q2-7 4-.3t4 .3q2.3-8.5 4.6 0'
            stroke-width='2.8'/>
    </g>
  </svg>

We redraw that exact artwork at high resolution with PIL (no SVG renderer needed),
then derive every Android icon size from it. Outputs follow the Hub Solar layout:
  res/mipmap-{mdpi..xxxhdpi}/ic_launcher.png   legacy launcher icons
  res/drawable/ic_launcher_foreground.png      adaptive foreground (108dp @4x)
  res/drawable/splash_logo.png                  splash / loading artwork
"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(BASE, "res")
CANVAS = 432  # adaptive icon layer = 108 dp at 4x
ORANGE = (0xD9, 0x77, 0x06, 255)
WHITE = (255, 255, 255, 255)

# Quadratic segments of the favicon's wave, in 48x48 viewBox coordinates.
WAVE_SEGMENTS = [
    ((14.6, 19.0), (16.1, 23.8)),
    ((17.6, 28.6), (19.2, 24.0)),
    ((21.2, 17.0), (23.2, 23.7)),
    ((25.2, 30.4), (27.2, 24.0)),
    ((29.5, 15.5), (31.8, 24.0)),
]


def quad_points(p0, control, p1, steps=48):
    out = []
    for i in range(steps + 1):
        t = i / float(steps)
        u = 1.0 - t
        x = u * u * p0[0] + 2 * u * t * control[0] + t * t * p1[0]
        y = u * u * p0[1] + 2 * u * t * control[1] + t * t * p1[1]
        out.append((x, y))
    return out


def draw_favicon(size=512):
    """Redraw the inline favicon.svg: orange rounded square, white dial + wave."""
    S = size * 2  # supersample for clean edges
    k = S / 48.0
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded square (#d97706), rx=11 of 48.
    draw.rounded_rectangle(
        (0, 0, S - 1, S - 1), radius=int(round(11 * k)), fill=ORANGE)

    sw = max(2, int(round(2.8 * k)))
    half = sw / 2.0

    # Circle: cx=24, cy=24, r=12.5, white 2.8px stroke.
    c, r = 24 * k, 12.5 * k
    draw.ellipse((c - r, c - r, c + r, c + r), outline=WHITE, width=sw)

    # Wave: sampled quadratic beziers with round caps + joins.
    points = []
    current = (13.0, 24.0)
    for control, end in WAVE_SEGMENTS:
        points.extend(quad_points(current, control, end))
        current = end
    scaled = [(x * k, y * k) for x, y in points]
    for a, b in zip(scaled, scaled[1:]):
        draw.line([a, b], fill=WHITE, width=sw)
    for x, y in scaled:
        draw.ellipse((x - half, y - half, x + half, y + half), fill=WHITE)

    return img.resize((size, size), Image.LANCZOS)


def logo():
    return draw_favicon()


def splash_logo(size=768):
    src = logo().resize((size, size), Image.LANCZOS)
    return src.filter(ImageFilter.UnsharpMask(radius=size / 256.0 * 2.0,
                                              percent=120,
                                              threshold=1))


def adaptive_foreground():
    return logo().resize((CANVAS, CANVAS), Image.LANCZOS)


def put(path, image):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    image.save(path, optimize=True)
    print("wrote", os.path.relpath(path, BASE))


print("[icons] drawing Hub AC-Plant project favicon")
for folder, px in [
    ("mipmap-mdpi", 48),
    ("mipmap-hdpi", 72),
    ("mipmap-xhdpi", 96),
    ("mipmap-xxhdpi", 144),
    ("mipmap-xxxhdpi", 192),
]:
    put(os.path.join(RES, folder, "ic_launcher.png"),
        logo().resize((px, px), Image.LANCZOS))

put(os.path.join(RES, "drawable", "splash_logo.png"), splash_logo())
put(os.path.join(RES, "drawable", "ic_launcher_foreground.png"), adaptive_foreground())
print("[icons] done")
