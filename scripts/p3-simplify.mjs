// p3-simplify: 例句译文繁转简（OpenCC t2s），原地更新 words-v2.json
import fs from 'node:fs';
import * as OpenCC from 'opencc-js';
const base = process.cwd();
const conv = OpenCC.Converter({ from: 'tw', to: 'cn' });
const words = JSON.parse(fs.readFileSync(base + '/data/words-v2.json', 'utf8'));
let changed = 0;
for (const w of words) {
  if (w.exZh) { const s = conv(w.exZh); if (s !== w.exZh) { w.exZh = s; changed++; } }
  if (w.meaning) { const s = conv(w.meaning); if (s !== w.meaning) w.meaning = s; }
}
fs.writeFileSync(base + '/data/words-v2.json', JSON.stringify(words));
const TRAD = '別給們說這來時後裡麼為學實發點聽見經開車馬鳥語話認識國寫讀變讓還進遠邊過問間陽陰隨隊際雙離電雲頭風飛體髮鬥魚鮮麗黃齊齒龍龜';
const hits = words.filter(w => w.exZh && [...w.exZh].some(c => TRAD.includes(c)));
console.log('converted exZh:', changed, '| residual trad-char rows:', hits.length);
if (hits.length) console.log(hits.slice(0, 5).map(w => w.word + ': ' + w.exZh).join('\n'));