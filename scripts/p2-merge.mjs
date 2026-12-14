// 合并主 map 与美/英分流 map，校验核心书 800×2 覆盖
import fs from 'node:fs';
const base = process.cwd();
const read = f => fs.existsSync(base + f) ? JSON.parse(fs.readFileSync(base + f, 'utf8')) : {};
const main = read('/data/audio-map.json');
const us = read('/data/audio-map-us.json');
const uk = read('/data/audio-map-uk.json');
for (const m of [us, uk]) for (const w in m) { main[w] = Object.assign(main[w] || {}, m[w]); }
fs.writeFileSync(base + '/data/audio-map.json', JSON.stringify(main));
const words = JSON.parse(fs.readFileSync(base + '/data/words-v2.json', 'utf8')).filter(w => w.b.includes(1)).map(w => w.word);
const miss = [];
for (const w of words) for (const ac of ['us', 'uk']) if (!(main[w] && main[w][ac])) miss.push(ac + '/' + w);
console.log('map words:', Object.keys(main).length, '| missing:', miss.length, miss.slice(0, 20).join(','));
