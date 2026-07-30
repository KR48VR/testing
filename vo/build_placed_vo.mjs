#!/usr/bin/env node
// Generate placed voiceover for a fixed, captioned video from a VO script JSON.
//
// Usage:
//   ELEVENLABS_API_KEY=... node build_placed_vo.mjs 1.5min [--force] [--dry-run]
//
// Reads  vo/script-<tag>.json
// Writes vo/clips/<tag>/<id>-<name>.mp3   (one clip per non-empty segment)
//        vo/demo-<tag>-vo.mp3             (full-length track, clips placed at startSec)
//
// Existing clips are reused (no credits spent) unless --force is passed.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tag = process.argv[2];
const force = process.argv.includes('--force');
const dryRun = process.argv.includes('--dry-run');
if (!tag) {
  console.error('usage: node build_placed_vo.mjs <tag> [--force] [--dry-run]');
  process.exit(1);
}

const script = JSON.parse(readFileSync(path.join(here, `script-${tag}.json`), 'utf8'));
const segs = script.segments.filter(s => s.vo && s.vo.trim());
const totalChars = segs.reduce((n, s) => n + s.vo.length, 0);
console.log(`${segs.length} segments with VO, ${totalChars} characters (~${totalChars} credits)`);

if (dryRun) {
  for (const s of segs) {
    const win = (s.endSec - s.startSec).toFixed(1);
    console.log(`  ${s.id} ${s.name.padEnd(16)} @${s.startSec}s window ${win}s  ${s.vo.split(/\s+/).length}w/${s.budgetWords}w`);
  }
  process.exit(0);
}

const apiKey = process.env.ELEVENLABS_API_KEY;
if (!apiKey) {
  console.error('ELEVENLABS_API_KEY is not set');
  process.exit(1);
}

const clipDir = path.join(here, 'clips', tag);
mkdirSync(clipDir, { recursive: true });
const v = script.voice;

async function tts(text, withSpeed) {
  const settings = {
    stability: v.stability,
    similarity_boost: v.similarity_boost,
    style: v.style,
  };
  if (withSpeed && v.speed && v.speed !== 1) settings.speed = v.speed;
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${v.voice_id}?output_format=mp3_44100_128`,
    {
      method: 'POST',
      headers: { 'xi-api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ text, model_id: v.model_id, voice_settings: settings }),
    },
  );
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return Buffer.from(await res.arrayBuffer());
}

function clipSeconds(file) {
  return parseFloat(execFileSync('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file,
  ]).toString());
}

const placed = [];
for (const s of segs) {
  const file = path.join(clipDir, `${s.id}-${s.name}.mp3`);
  if (force || !existsSync(file)) {
    process.stdout.write(`  ${s.id} ${s.name}... `);
    let buf;
    try {
      buf = await tts(s.vo, true);
    } catch (e) {
      // Older accounts/models can reject voice_settings.speed — retry without it.
      if (!/speed/i.test(String(e))) throw e;
      console.log('(speed rejected, retrying without)');
      buf = await tts(s.vo, false);
    }
    writeFileSync(file, buf);
    console.log('ok');
  }
  const dur = clipSeconds(file);
  const win = s.endSec - s.startSec;
  const flag = dur > win + 0.75 ? `  ** ${(dur - win).toFixed(1)}s OVER window` : '';
  console.log(`  ${s.id} ${s.name.padEnd(16)} ${dur.toFixed(2)}s / window ${win.toFixed(1)}s${flag}`);
  placed.push({ file, delayMs: Math.round(s.startSec * 1000) });
}

// Assemble: silent base the length of the video, each clip delayed to its startSec.
const out = path.join(here, `demo-${tag}-vo.mp3`);
const inputs = placed.flatMap(p => ['-i', p.file]);
const delays = placed
  .map((p, i) => `[${i + 1}:a]adelay=${p.delayMs}|${p.delayMs}[d${i}]`)
  .join(';');
const mixIn = placed.map((_, i) => `[d${i}]`).join('');
const filter = `${delays};[0:a]${mixIn}amix=inputs=${placed.length + 1}:normalize=0:duration=first[out]`;
execFileSync('ffmpeg', [
  '-y', '-f', 'lavfi', '-t', String(script.duration), '-i', 'anullsrc=r=44100:cl=stereo',
  ...inputs, '-filter_complex', filter, '-map', '[out]',
  '-c:a', 'libmp3lame', '-b:a', '192k', out,
], { stdio: ['ignore', 'ignore', 'pipe'] });
console.log(`\nwrote ${out} (${clipSeconds(out).toFixed(2)}s)`);
