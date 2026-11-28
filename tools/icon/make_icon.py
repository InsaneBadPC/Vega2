"""
Vega2 — generator ikon aplikace.

Kresli vlastni vektorovou znacku (V-krystal, dvojita orbitalni draha, sparkle,
oranzova kometa) ve 4x supersamplingu a exportuje vsechny Android/Web varianty.

Pouziti: python _design/make_icon.py <koren_projektu>
"""
from __future__ import annotations

import math
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

SS = 4  # supersampling

BG_TOP = (7, 17, 40)
BG_BOTTOM = (1, 4, 11)
GLOW = (26, 150, 226)
V_LIGHT = (233, 251, 255)
V_LIGHT_2 = (176, 232, 252)
V_DARK = (74, 186, 246)
V_DARK_2 = (22, 108, 190)
ORANGE = (255, 116, 18)
ORANGE_LIGHT = (255, 196, 138)
BLUE_RING = (46, 127, 224)
BLUE_RING_2 = (128, 220, 255)
WHITE = (255, 255, 255)


def rotate(v, deg):
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    return (v[0] * c - v[1] * s, v[0] * s + v[1] * c)


def ring_polygon(cx, cy, rx, ry, rot_deg, width, a0_deg, a1_deg, taper=0.0, steps=260):
    outer, inner = [], []
    for i in range(steps + 1):
        t = i / steps
        ang = a0_deg + (a1_deg - a0_deg) * t
        r = math.radians(ang)
        px, py = math.cos(r) * rx, math.sin(r) * ry
        nx, ny = math.cos(r) / rx, math.sin(r) / ry
        nl = math.hypot(nx, ny) or 1.0
        nx, ny = nx / nl, ny / nl
        w = width * (1.0 - taper * t)
        ox, oy = rotate((px + nx * w / 2, py + ny * w / 2), rot_deg)
        ix, iy = rotate((px - nx * w / 2, py - ny * w / 2), rot_deg)
        outer.append((cx + ox, cy + oy))
        inner.append((cx + ix, cy + iy))
    return outer + inner[::-1]


def sparkle(cx, cy, r, inner=0.15):
    pts = []
    for i in range(8):
        ang = math.radians(i * 45 - 90)
        rad = r if i % 2 == 0 else r * inner
        pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    return pts


def gradient(size, p0, p1, c0, c1, steps=256):
    img = Image.new("RGB", (size, size), c0)
    d = ImageDraw.Draw(img)
    length = math.hypot(p1[0] - p0[0], p1[1] - p0[1]) or 1.0
    for i in range(steps):
        t = i / (steps - 1)
        col = tuple(round(c0[k] + (c1[k] - c0[k]) * t) for k in range(3))
        x = p0[0] + (p1[0] - p0[0]) * t
        y = p0[1] + (p1[1] - p0[1]) * t
        d.line([(x - 6000, y - 6000), (x + 6000, y + 6000)], fill=col,
               width=int(length / steps) + 2)
    return img


def fill(img, pts, c0, c1=None, axis=None, clip=None, alpha=255):
    w, h = img.size
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).polygon([(round(p[0]), round(p[1])) for p in pts], fill=255)
    if clip is not None:
        mask = ImageChops.multiply(mask, clip)
    if alpha < 255:
        mask = mask.point(lambda v: int(v * alpha / 255))
    if c1 is None:
        layer = Image.new("RGBA", (w, h), tuple(c0) + (255,))
    else:
        ax = axis or (0, 0, w, h)
        layer = gradient(max(w, h), (ax[0], ax[1]), (ax[2], ax[3]), c0, c1) \
            .resize((w, h)).convert("RGBA")
    img.paste(layer, (0, 0), mask)


def radial_glow(size, cx, cy, r, alpha):
    layer = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(layer)
    steps = 48
    for i in range(steps, 0, -1):
        t = i / steps
        rr = r * t
        d.ellipse([cx - rr, cy - rr * 0.94, cx + rr, cy + rr * 0.94],
                  fill=int(alpha * (1 - t) ** 1.9))
    return layer.filter(ImageFilter.GaussianBlur(size / 80))


def background(size):
    img = Image.new("RGB", (size, size), BG_BOTTOM)
    d = ImageDraw.Draw(img)
    for y in range(size):
        t = y / (size - 1)
        d.line([(0, y), (size, y)],
               fill=tuple(round(BG_TOP[k] + (BG_BOTTOM[k] - BG_TOP[k]) * t) for k in range(3)))
    img = img.convert("RGBA")
    glow = Image.new("RGBA", (size, size), GLOW + (0,))
    glow.putalpha(radial_glow(size, size * 0.5, size * 0.45, size * 0.64, 96))
    img.alpha_composite(glow)

    star = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(star)
    rnd = 20261128
    for _ in range(54):
        rnd = (rnd * 1103515245 + 12345) % 2147483648
        x = (rnd % 1000) / 1000 * size
        rnd = (rnd * 1103515245 + 12345) % 2147483648
        y = (rnd % 1000) / 1000 * size
        rnd = (rnd * 1103515245 + 12345) % 2147483648
        a = 14 + (rnd % 50)
        rr = size * (0.0011 + (rnd % 6) * 0.00032)
        sd.ellipse([x - rr, y - rr, x + rr, y + rr], fill=(190, 232, 255, a))
    img.alpha_composite(star)
    return img


# geometrie pera V (jednotkove souradnice 0..1)
V_OUTER_L = (0.208, 0.163)
V_APEX = (0.500, 0.808)
V_OUTER_R = (0.792, 0.163)
V_INNER_L = (0.306, 0.209)
V_INNER_R = (0.694, 0.209)
V_NOTCH = (0.500, 0.548)


def draw_mark(size, span):
    S = size
    L = S * span
    cx = cy = S / 2
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))

    def P(p):
        return (cx + (p[0] - 0.5) * L, cy + (p[1] - 0.46) * L)

    eye = P((0.5, 0.5))

    # --- orbitalni drahy ---
    r1 = ring_polygon(eye[0], eye[1], L * 0.455, L * 0.173, -21, L * 0.0155, 0, 360)
    fill(layer, r1, (30, 104, 208), (140, 228, 255), axis=(*P((0.02, 0.1)), *P((0.98, 0.88))))
    r2 = ring_polygon(eye[0], eye[1], L * 0.392, L * 0.133, 26, L * 0.0055, 0, 360)
    fill(layer, r2, (20, 62, 140), (62, 152, 220), axis=(*P((0, 0)), *P((1, 1))), alpha=210)

    # --- V krystal: dva facety delene svislou osou ---
    v = [P(V_OUTER_L), P(V_APEX), P(V_OUTER_R), P(V_INNER_R), P(V_NOTCH), P(V_INNER_L)]
    left_mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(left_mask).polygon([(round(p[0]), round(p[1])) for p in v], fill=255)
    half = Image.new("L", (S, S), 0)
    ImageDraw.Draw(half).rectangle([0, 0, int(cx), S], fill=255)
    left_clip = ImageChops.multiply(left_mask, half)
    right_clip = ImageChops.multiply(left_mask, ImageChops.invert(half))

    fill(layer, v, V_LIGHT, V_LIGHT_2, axis=(*P((0.16, 0.1)), *P((0.5, 0.85))), clip=left_clip)
    fill(layer, v, V_DARK, V_DARK_2, axis=(*P((0.5, 0.1)), *P((0.84, 0.9))), clip=right_clip)
    # jemny svetelny zlom na leve hrane leveho pera
    fill(layer, [P(V_OUTER_L), P(V_INNER_L), P(V_NOTCH), P(V_APEX)],
         WHITE, (214, 246, 255), axis=(*P((0.18, 0.15)), *P((0.34, 0.9))), alpha=0)

    # --- sparkle v otevrenem V ---
    sp = P((0.5, 0.405))
    fill(layer, sparkle(sp[0], sp[1], L * 0.108), WHITE, (170, 238, 255),
         axis=(sp[0], sp[1] - L * 0.11, sp[0], sp[1] + L * 0.11))

    # --- oranzova kometa ---
    comet = ring_polygon(eye[0], eye[1], L * 0.5, L * 0.196, -21, L * 0.0115, 22, 56, taper=0.9)
    fill(layer, comet, ORANGE_LIGHT, ORANGE, axis=(*P((0.85, 0.12)), *P((0.64, 0.9))))
    return layer


def compose(size, span, with_bg=True):
    S = int(size * SS)
    base = background(S) if with_bg else Image.new("RGBA", (S, S), (0, 0, 0, 0))
    mark = draw_mark(S, span)
    halo = Image.new("RGBA", (S, S), (110, 220, 255, 0))
    halo.putalpha(mark.getchannel("A").filter(ImageFilter.GaussianBlur(S * 0.012))
                  .point(lambda v: int(v * 0.5)))
    base.alpha_composite(halo)
    base.alpha_composite(mark)
    return base.resize((size, size), Image.LANCZOS)


def circle(img):
    size = img.size[0]
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
    out = img.copy()
    out.putalpha(mask)
    return out


DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
SPLASH = [("drawable", 1280, 1280), ("drawable-land-hdpi", 1280, 720),
          ("drawable-port-hdpi", 720, 1280), ("drawable-land-xhdpi", 1920, 1280),
          ("drawable-port-xhdpi", 1280, 1920), ("drawable-land-xxhdpi", 2560, 1600),
          ("drawable-port-xxhdpi", 1600, 2560)]


def main(root):
    res = os.path.join(root, "android", "app", "src", "main", "res")
    os.makedirs(res, exist_ok=True)
    design = os.path.join(root, "_design")
    os.makedirs(design, exist_ok=True)

    compose(1024, 0.68).save(os.path.join(design, "vega2-icon-1024.png"))
    circle(compose(1024, 0.62)).save(os.path.join(design, "vega2-icon-round-1024.png"))
    compose(512, 0.72).save(os.path.join(design, "vega2-playstore-512.png"))

    for name, scale in DENSITIES.items():
        d = os.path.join(res, f"mipmap-{name}")
        os.makedirs(d, exist_ok=True)
        legacy = int(48 * scale)
        compose(legacy, 0.84).save(os.path.join(d, "ic_launcher.png"))
        circle(compose(legacy, 0.74)).save(os.path.join(d, "ic_launcher_round.png"))
        fg = int(108 * scale)
        compose(fg, 0.48, with_bg=False).save(os.path.join(d, "ic_launcher_foreground.png"))
        bw = int(108 * scale)
        background(bw * 2).resize((bw, bw), Image.LANCZOS).save(
            os.path.join(d, "ic_launcher_background.png"))
        mono = Image.new("RGBA", (bw * 2, bw * 2), (255, 255, 255, 0))
        mono.putalpha(draw_mark(bw * 2, 0.48).getchannel("A"))
        mono.resize((bw, bw), Image.LANCZOS).save(
            os.path.join(d, "ic_launcher_monochrome.png"))

    for folder, w, h in SPLASH:
        dd = os.path.join(res, folder)
        os.makedirs(dd, exist_ok=True)
        base = background(max(w, h)).resize((w, h), Image.LANCZOS)
        logo = compose(int(min(w, h) * 0.46), 0.68, with_bg=False)
        base.alpha_composite(logo, ((w - logo.size[0]) // 2, (h - logo.size[1]) // 2))
        base.save(os.path.join(dd, "splash.png"))

    web = os.path.join(root, "public")
    os.makedirs(web, exist_ok=True)
    compose(192, 0.84).save(os.path.join(web, "icon-192.png"))
    compose(512, 0.84).save(os.path.join(web, "icon-512.png"))
    compose(180, 0.84).save(os.path.join(web, "apple-touch-icon.png"))
    compose(64, 0.88).save(os.path.join(web, "favicon-64.png"))
    print("hotovo")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.getcwd())
