// P2: 核心书 800 词 × 英美双音 → Edge 神经语音 mp3（断点续跑 + 限速 + 重试）
import { EdgeTTS } from 'node-edge-tts';
import fs from 'node:fs';

const base = process.cwd();
const words = JSON.parse(fs.readFileSync(base + '/data/words-v2.json', 'utf8'))
  .filter(w => w.b.includes(1)).map(w => w.word);
const VOICES = { us: 'en-US-AriaNeural', uk: 'en-GB-SoniaNeural' };
const LANGS = { us: 'en-US', uk: 'en-GB' };
for (const ac of ['us', 'uk']) fs.mkdirSync(base + '/data/audio/' + ac, { recursive: true });

const jobs = [];
for (const w of words) for (const ac of ['us', 'uk']) jobs.push({ w, ac });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const valid = p => fs.existsSync(p) && fs.statSync(p).size > 2000;

let done = 0; const fail = [];
// 全局限速：任意两次请求间隔 >= 500ms
let lastReq = 0;
async function gate() {
  const now = Date.now();
  const wait = Math.max(0, lastReq + 400 - now);
  lastReq = now + wait;
  if (wait) await sleep(wait);
}
async function worker() {
  while (jobs.length) {
    const j = jobs.shift();
    const path = base + '/data/audio/' + j.ac + '/' + j.w + '.mp3';
    if (valid(path)) { done++; continue; }
    let ok = false;
    for (let attempt = 0; attempt < 5 && !ok; attempt++) {
      await gate();
      try {
        const tts = new EdgeTTS({ voice: VOICES[j.ac], lang: LANGS[j.ac], outputFormat: 'audio-24khz-48kbitrate-mono-mp3', timeout: 25000 });
        await tts.ttsPromise(j.w, path);
        ok = valid(path);
      } catch (e) {
        const msg = String(e && e.message || e);
        if (attempt === 0 && done % 50 === 0) console.log('retry', j.ac, j.w, msg.slice(0, 60));
        await sleep(1500 * (attempt + 1));
      }
    }
    if (!ok) { fail.push(j); console.log('FAIL', j.ac, j.w); }
    done++;
    if (done % 100 === 0) console.log('progress', done, '/', 1600, 'fail', fail.length);
  }
}
await Promise.all([worker(), worker()]);
fs.writeFileSync(base + '/data/audio-failures.json', JSON.stringify(fail));
console.log('DONE generated:', done - fail.length, 'fail:', fail.length);
