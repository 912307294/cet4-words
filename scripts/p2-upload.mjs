// P2: 核心书双音 mp3 批量上传 CDN，生成 audio-map.json（断点续跑）
import fs from 'node:fs';
import { execFile } from 'node:child_process';

const base = process.cwd();
const words = JSON.parse(fs.readFileSync(base + '/data/words-v2.json', 'utf8'))
  .filter(w => w.b.includes(1)).map(w => w.word);
const tag = process.env.MAP_TAG || '';
const acFilter = process.env.AC_FILTER || '';
const mapFile = base + '/data/audio-map' + tag + '.json';
const map = fs.existsSync(mapFile) ? JSON.parse(fs.readFileSync(mapFile, 'utf8')) : {};
const mainMap = tag && fs.existsSync(base + '/data/audio-map.json') ? JSON.parse(fs.readFileSync(base + '/data/audio-map.json', 'utf8')) : {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const valid = p => fs.existsSync(p) && fs.statSync(p).size > 2000 && (Date.now() - fs.statSync(p).mtimeMs) > 5000;

const jobs = [];
for (const w of words) for (const ac of ['us', 'uk']) {
  if (acFilter && ac !== acFilter) continue;
  if ((map[w] && map[w][ac]) || (mainMap[w] && mainMap[w][ac])) continue;
  const rel = './data/audio/' + ac + '/' + w + '.mp3';
  if (!valid(base + '/data/audio/' + ac + '/' + w + '.mp3')) continue;
  jobs.push({ w, ac, rel });
}
console.log('jobs to upload:', jobs.length);

function upload(rel) {
  return new Promise(res => {
    execFile('lark-cli', ['drive', '+html-image-upload', '--file', rel], { cwd: base, shell: true, timeout: 60000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err || !stdout) {
        if (debugN < 6) { debugN++; fs.appendFileSync(base + '/data/upload-debug.jsonl', JSON.stringify({ rel, err: err && err.message, out: (stdout || '').slice(0, 400), errout: (stderr || '').slice(0, 400) }) + '\n'); }
        return res(null);
      }
      try { const j = JSON.parse(stdout); res(j && j.ok && j.data && j.data.url ? j.data.url : null); }
      catch (e) {
        if (debugN < 6) { debugN++; fs.appendFileSync(base + '/data/upload-debug.jsonl', JSON.stringify({ rel, parse: e.message, out: (stdout || '').slice(0, 400), errout: (stderr || '').slice(0, 400) }) + '\n'); }
        res(null);
      }
    });
  });
}
let debugN = 0;
let done = 0; const fail = []; let consec = 0;
const chunk = +process.env.CHUNK || 1e9;
function persist() { fs.writeFileSync(mapFile, JSON.stringify(map)); }
async function worker() {
  while (jobs.length) {
    if (done >= chunk) { console.log('chunk limit reached, exit for fresh token'); break; }
    const j = jobs.shift();
    let url = await upload(j.rel);
    if (!url) { await sleep(4000); url = await upload(j.rel); }
    if (!url) { await sleep(8000); url = await upload(j.rel); }
    if (url) { (map[j.w] || (map[j.w] = {}))[j.ac] = url; consec = 0; }
    else {
      fail.push(j); consec++;
      if (consec >= 10) { console.log('circuit break: cooling 90s'); persist(); await sleep(90000); consec = 0; }
    }
    done++;
    if (done % 50 === 0) { persist(); console.log('uploaded', done, 'fail', fail.length); }
    await sleep(600);
  }
}
await worker();
persist();
fs.writeFileSync(base + '/data/audio-upload-failures' + tag + '.json', JSON.stringify(fail));
console.log('DONE uploaded:', done - fail.length, 'fail:', fail.length, 'map words:', Object.keys(map).length);
