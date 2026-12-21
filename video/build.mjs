#!/usr/bin/env node
// video/build.mjs: turn a narration script into a 1920x1080 video. No service: voice = Kokoro on this box (tts.py),
// pictures = one typeset frame per scene drawn in headless Chromium, joined by ffmpeg with a slow push-in and short fades.
// Script format (markdown): scenes separated by a blank line + '---'; in a scene, a line 'ON SCREEN: <text>' is what is shown
// (use ' | ' to split a big figure from its caption, e.g. 'ON SCREEN: 61% | of carers are daughters'); the rest is spoken.
// An optional first line '# Title' and a final 'SOURCES:' list (shown on the last frame, not spoken).
//   build.mjs <script.md> <out.mp4> [--voice am_michael] [--site genxlinked.com]
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { execFileSync } from 'node:child_process';
import { chromium } from '/home/ubuntu/source/a9n9/node_modules/playwright-core/index.mjs';
const [src, out] = process.argv.slice(2); const opt = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
if (!src || !out) { console.error('usage: build.mjs <script.md> <out.mp4> [--voice v] [--site s]'); process.exit(2); }
const voice = opt('--voice', 'am_michael'), site = opt('--site', 'genxlinked.com'), FPS = 30;
let md = fs.readFileSync(src, 'utf8').replace(/\r/g, '');
let sources = []; const sm = md.match(/\n\s*SOURCES:\s*\n([\s\S]*)$/i); if (sm) { sources = sm[1].split('\n').map((l) => l.replace(/^[-*\d.\s]+/, '').trim()).filter(Boolean); md = md.slice(0, sm.index); }
const title = (md.match(/^#\s+(.+)$/m) || [])[1] ?? path.basename(src, '.md'); md = md.replace(/^#\s+.+$/m, '');
const scenes = md.split(/\n\s*---+\s*\n/).map((b) => { const on = (b.match(/^\s*ON SCREEN:\s*(.+)$/im) || [])[1] ?? ''; const say = b.replace(/^\s*ON SCREEN:.*$/gim, '').replace(/[*_#>]/g, '').trim(); return { on: on.trim(), say }; }).filter((s) => s.say);
if (!scenes.length) { console.error('no scenes'); process.exit(1); }
const W = fs.mkdtempSync(path.join(os.tmpdir(), 'video-')); fs.writeFileSync(`${W}/scenes.json`, JSON.stringify(scenes));
const dur = JSON.parse(execFileSync('/home/ubuntu/a9n9/video/venv/bin/python', [new URL('./tts.py', import.meta.url).pathname, `${W}/scenes.json`, W, voice], { maxBuffer: 1e7, timeout: 3600e3 }).toString().trim().split('\n').pop());
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const frame = (s, i) => { const [big, cap] = s.on.includes('|') ? s.on.split('|').map((x) => x.trim()) : [null, s.on]; const body = i === 0 ? `<div class="k">GenXLinked</div><h1>${esc(title)}</h1><p class="c">${esc(cap || '')}</p>` : big ? `<div class="big">${esc(big)}</div><p class="c">${esc(cap)}</p>` : `<p class="q">${esc(cap || '')}</p>`;
  return `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}body{width:1920px;height:1080px;background:#14171c;color:#f1ece2;font-family:Georgia,'Times New Roman',serif;display:flex;flex-direction:column;justify-content:center;padding:0 170px;box-sizing:border-box;position:relative}
  .k{font:600 30px/1 Helvetica,Arial,sans-serif;letter-spacing:.22em;text-transform:uppercase;color:#e0a458;margin-bottom:40px}h1{font-size:104px;line-height:1.06;margin:0;font-weight:500;max-width:1500px}.big{font:700 300px/1 Helvetica,Arial,sans-serif;color:#e0a458;letter-spacing:-.02em}.c{font-size:58px;line-height:1.25;margin:34px 0 0;max-width:1400px;color:#d9d3c7}.q{font-size:84px;line-height:1.2;margin:0;max-width:1500px}
  .f{position:absolute;left:170px;right:170px;bottom:64px;display:flex;justify-content:space-between;font:400 26px/1 Helvetica,Arial,sans-serif;color:#8d8a84}.bar{position:absolute;left:0;bottom:0;height:8px;background:#e0a458;width:${Math.round(((i + 1) / (scenes.length + 1)) * 100)}%}</style>
  ${body}<div class="f"><span>${esc(site)}</span><span>AI voice · sources at the end and in the description</span></div><div class="bar"></div>`; };
const endFrame = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0}body{width:1920px;height:1080px;background:#14171c;color:#f1ece2;font-family:Helvetica,Arial,sans-serif;padding:110px 170px;box-sizing:border-box}h2{font:600 30px/1 Helvetica;letter-spacing:.22em;text-transform:uppercase;color:#e0a458;margin:0 0 36px}li{font-size:${sources.length > 8 ? 26 : 32}px;line-height:1.35;margin:0 0 12px;color:#d9d3c7}ol{margin:0;padding-left:1.2em}.s{position:absolute;bottom:80px;left:170px;font:500 44px Georgia,serif}</style><h2>Sources</h2><ol>${sources.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><div class="s">Read the full piece at ${esc(site)}</div>`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] }); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
for (let i = 0; i < scenes.length; i++) { await p.setContent(frame(scenes[i], i)); await p.screenshot({ path: `${W}/f${String(i).padStart(2, '0')}.png` }); }
await p.setContent(endFrame); await p.screenshot({ path: `${W}/end.png` }); await b.close();
const ff = (a) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...a], { timeout: 3600e3 });
const clips = [];
for (let i = 0; i < scenes.length; i++) { const n = String(i).padStart(2, '0'), d = dur[i], fr = Math.ceil(d * FPS), c = `${W}/c${n}.mp4`;
  ff(['-loop', '1', '-i', `${W}/f${n}.png`, '-i', `${W}/s${n}.wav`, '-vf', `scale=2112:1188,zoompan=z='1+0.06*on/${fr}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${fr}:s=1920x1080:fps=${FPS},fade=t=in:st=0:d=0.4,fade=t=out:st=${Math.max(0, d - 0.4).toFixed(2)}:d=0.4,format=yuv420p`, '-frames:v', String(fr), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-shortest', c]); clips.push(c); }
if (sources.length) { const c = `${W}/cend.mp4`; ff(['-loop', '1', '-i', `${W}/end.png`, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '8', '-vf', `fps=${FPS},fade=t=in:st=0:d=0.4,format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', c]); clips.push(c); }
fs.writeFileSync(`${W}/list.txt`, clips.map((c) => `file '${c}'`).join('\n')); ff(['-f', 'concat', '-safe', '0', '-i', `${W}/list.txt`, '-c', 'copy', '-movflags', '+faststart', out]);
console.log(JSON.stringify({ out, scenes: scenes.length, seconds: Math.round(dur.reduce((a, x) => a + x, 0) + (sources.length ? 8 : 0)), words: scenes.reduce((a, s) => a + s.say.split(/\s+/).length, 0), sources: sources.length, work: W }));
