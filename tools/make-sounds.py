#!/usr/bin/env python3
"""Writes the sounds in sounds/: short tones that fade away, made from sines.

Nothing is sampled or downloaded, so the files carry no licence but the
plugin's own. Run it again after a change here; the output is the same every
time. Needs only Python's standard library.

    python3 tools/make-sounds.py
"""
import math
import os
import struct
import wave

RATE = 44100
PEAK = 0.55  # of full scale, so no sound is louder than another by its peak


def tone(seconds, partials, start=0.0, glide=None):
    """One struck note: `partials` is a list of (hertz, level, seconds for the
    level to fall to about a third). `glide` is (ratio, seconds): the pitch
    starts that much higher and settles in that time."""
    out = [0.0] * int(seconds * RATE)
    first = int(start * RATE)
    for hertz, level, fall in partials:
        phase = 0.0
        for i in range(first, len(out)):
            t = (i - first) / RATE
            bend = 1.0 + (glide[0] - 1.0) * math.exp(-t / glide[1]) if glide else 1.0
            phase += 2 * math.pi * hertz * bend / RATE
            out[i] += level * math.exp(-t / fall) * math.sin(phase)
    # A few milliseconds to rise, so the note starts without a click.
    rise = int(0.004 * RATE)
    for i in range(rise):
        if first + i < len(out):
            out[first + i] *= 0.5 - 0.5 * math.cos(math.pi * i / rise)
    return out


def mix(*notes):
    out = [0.0] * max(len(n) for n in notes)
    for note in notes:
        for i, value in enumerate(note):
            out[i] += value
    return out


def write(name, samples):
    # The last moments fade to nothing, so the file does not end on a step.
    fade = int(0.05 * RATE)
    for i in range(fade):
        samples[-1 - i] *= i / fade
    top = max(abs(s) for s in samples)
    path = os.path.join(os.path.dirname(__file__), "..", "sounds", name + ".wav")
    with wave.open(path, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(b"".join(
            struct.pack("<h", int(round(s / top * PEAK * 32767))) for s in samples))


# A clean high note.
write("ping", tone(1.0, [(880, 1.0, 0.22), (1760, 0.18, 0.10)]))

# A small bell: the overtones of a struck bar, the higher the shorter.
write("bell", tone(1.8, [(660, 1.0, 0.45), (660 * 2.76, 0.45, 0.25),
                         (660 * 5.40, 0.22, 0.12), (660 * 8.93, 0.10, 0.06)]))

# Two notes, the second a fourth above the first.
write("chime", mix(
    tone(1.6, [(659.26, 1.0, 0.30), (1318.5, 0.20, 0.15)]),
    tone(1.6, [(880.00, 1.0, 0.38), (1760.0, 0.20, 0.18)], start=0.16)))

# A low wooden knock, like a marimba bar.
write("wood", tone(0.6, [(392, 1.0, 0.09), (392 * 4, 0.30, 0.03), (392 * 9.2, 0.08, 0.012)]))

# A high note with a slow shimmer, from two sines a few hertz apart.
write("glass", tone(1.6, [(1567.98, 1.0, 0.40), (1571.5, 0.8, 0.40), (3135.96, 0.15, 0.15)]))

# A soft note that falls into place.
write("drop", tone(0.7, [(330, 1.0, 0.14), (660, 0.12, 0.06)], glide=(1.9, 0.045)))
