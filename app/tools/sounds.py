# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy"]
# ///
"""Prepares the recordings in data/cache/assets/sounds (BigSoundBank, CC0) for the app. Needs ffmpeg. Usage: uv run app/tools/sonidos.py

From each vehicle it takes the stretch where it passes by, removes the rise and fall in volume and closes it into a loop: the app sets how loud it is, which side it comes from and its pitch according to where it is.
From the hub it extracts single ratchet clicks, from the end of the recording, when the wheel is almost stopped."""

import base64, json, subprocess, sys, tempfile
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SOURCE_DIR = ROOT / "data/cache/assets/sounds"
A = ROOT / "app/public/sounds"
HZ = 48000
LOOPS = {
    "car": ("car-passing-50km-h-3-s2987", 4.6, 6.85),
    "motorbike": ("2-motorcycle-passing-s0906", 2.7, 5.2),
    "passengers": ("passage-of-a-train-6-s3416", 9.3, 14.3),
    "freight": ("freight-train-crossing-s3341", 10.5, 22.5),
}
CROSSFADE, MARGIN, LEVEL = 0.4, 0.25, 0.1  # seconds, seconds, mean volume


def read(name):
    q = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", SOURCE_DIR / f"{name}.wav", "-ac", "1", "-ar", str(HZ), "-f", "f32le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(q, np.float32).astype(float)


def save(name, x):
    with tempfile.NamedTemporaryFile(suffix=".f32") as t:
        t.write(x.astype(np.float32).tobytes())
        t.flush()
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-y",
                "-f",
                "f32le",
                "-ar",
                str(HZ),
                "-ac",
                "1",
                "-i",
                t.name,
                "-c:a",
                "aac",
                "-b:a",
                "96k",
                A / f"{name}.m4a",
            ],
            check=True,
        )


def make_loop(x, start, until):
    """Even volume, end crossfaded with the start and a repeated margin on each side: AAC adds silence at the front, so the loop does not hit it."""
    c, g = int(CROSSFADE * HZ), int(MARGIN * HZ)
    x = x[int(start * HZ) : int(until * HZ) + c]
    n = int(0.6 * HZ)
    v = np.hanning(n)
    level = np.sqrt(np.convolve(np.pad(x**2, n, "reflect"), v / v.sum(), "same")[n:-n])
    x = x / level * LEVEL
    k = np.linspace(0, 1, c)
    y = x[:-c].copy()
    y[:c] = x[:c] * np.sqrt(k) + x[-c:] * np.sqrt(1 - k)
    return np.concatenate([y[-g:], y, y[:g]]), len(y) / HZ


def ratchet(x, how_many=6):
    """The cleanest clicks: high peak and little noise before."""
    x = x - np.convolve(x, np.ones(96) / 96, "same")
    before, duration = int(0.0006 * HZ), int(0.02 * HZ)
    z = x[int(44 * HZ) : int(55 * HZ)]
    e = np.convolve(z**2, np.ones(48) / 48, "same")
    out = []
    for i in np.argsort(-e):
        if i < HZ // 20 or i > len(z) - duration * 2 or any(abs(i - j) < HZ // 20 for j, _ in out):
            continue
        p = i - 48 + int(np.argmax(np.abs(z[i - 48 : i + 48])))
        g = z[p - before : p - before + duration].copy()
        g[:before] *= np.linspace(0, 1, before)
        g *= np.minimum(1, np.linspace(4, 0, duration))
        out.append((i, g / np.abs(g).max()))
        if len(out) == how_many:
            break
    return [g for _, g in out]


if __name__ == "__main__":
    if not SOURCE_DIR.exists():
        sys.exit(f"Missing recordings in {SOURCE_DIR}: docs/assets.md says where to download them")
    A.mkdir(parents=True, exist_ok=True)
    cards = {}
    for k, (f, a, b) in LOOPS.items():
        y, duration = make_loop(read(f), a, b)
        save(k, y)
        cards[k] = {"start": MARGIN, "duration": round(duration, 5)}
    c = read("recent-car-horn-2-s0258")[: int(0.7 * HZ)]
    c[-int(0.12 * HZ) :] *= np.linspace(1, 0, int(0.12 * HZ))
    save("horn", c / np.abs(c).max() * 0.5)
    (ROOT / "app/src/valley/sounds.json").write_text(
        json.dumps(
            {
                "loops": cards,
                "hz": HZ,
                "ratchet": [
                    base64.b64encode((g * 32767).astype("<i2").tobytes()).decode() for g in ratchet(read("bicycle-rear-wheel-s0140"))
                ],
            }
        )
    )
    for f in sorted(A.glob("*")):
        print(f.name, f.stat().st_size // 1024, "KB")
    print(cards)
