import fs from 'node:fs';
const base = process.cwd();
const words = JSON.parse(fs.readFileSync(base + '/data/words-v2.json', 'utf8'));
const extra = JSON.parse(fs.readFileSync(base + '/data/curated-extra.json', 'utf8'));
let n = 0;
for (const w of words) {
  const e = extra[w.word];
  if (e && !w.ex) { w.ex = e.ex; w.exZh = e.exZh; w.exAttr = ''; n++; }
}
fs.writeFileSync(base + '/data/words-v2.json', JSON.stringify(words));
const b1 = words.filter(w => w.b.includes(1));
console.log('curated applied:', n, '| b1 coverage:', b1.filter(w => w.ex).length + '/' + b1.length);
for (const b of [2, 3, 4]) {
  const bw = words.filter(w => w.b.includes(b));
  console.log('b' + b + ' coverage:', bw.filter(w => w.ex).length + '/' + bw.length);
}
