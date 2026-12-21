#!/usr/bin/env python3
"""Speak each scene of a parsed script with the open-source Kokoro voice (runs on this box, no service).
   tts.py <scenes.json> <outdir> [voice]   writes <outdir>/s<NN>.wav and prints durations as JSON."""
import json, sys, numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
M = '/home/ubuntu/a9n9/video/models'
k = Kokoro(f'{M}/kokoro-v1.0.onnx', f'{M}/voices-v1.0.bin')
scenes, out, voice = json.load(open(sys.argv[1])), sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else 'am_michael')
dur = []
for i, s in enumerate(scenes):
    parts = []
    for para in [p.strip() for p in s['say'].split('\n') if p.strip()]:
        a, sr = k.create(para, voice=voice, speed=0.95, lang='en-us'); parts += [a, np.zeros(int(sr * 0.45), dtype=a.dtype)]
    a = np.concatenate(parts + [np.zeros(int(sr * 0.5), dtype=parts[0].dtype)]); sf.write(f'{out}/s{i:02d}.wav', a, sr); dur.append(round(len(a) / sr, 2))
print(json.dumps(dur))
