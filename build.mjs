import fs from 'node:fs';

const base = process.cwd();
const wordsFile = fs.existsSync(base + '/data/words-v2.json') ? '/data/words-v2.json' : '/data/words.json';
const words = JSON.parse(fs.readFileSync(base + wordsFile, 'utf8'));
const migrate = fs.existsSync(base + '/data/migrate-map.json') ? JSON.parse(fs.readFileSync(base + '/data/migrate-map.json', 'utf8')) : {};
const audio = fs.existsSync(base + '/data/audio-map.json') ? JSON.parse(fs.readFileSync(base + '/data/audio-map.json', 'utf8')) : {};
const enrich = fs.existsSync(base + '/data/enrich-map.json') ? JSON.parse(fs.readFileSync(base + '/data/enrich-map.json', 'utf8')) : {};
const tpl = fs.readFileSync(base + '/src/template.html', 'utf8');
const app = fs.readFileSync(base + '/src/app.js', 'utf8');

let html = tpl.replace('/*__WORDS__*/[]', JSON.stringify(words));
html = html.replace('/*__MIGRATE__*/{}', JSON.stringify(migrate));
html = html.replace('/*__AUDIO__*/{}', JSON.stringify(audio));
html = html.replace('/*__ENRICH__*/{}', () => JSON.stringify(enrich));
html = html.replace('/*__APP__*/', () => app);

fs.writeFileSync(base + '/cet4-words.html', html);
console.log('built:', (fs.statSync(base + '/cet4-words.html').size / 1024).toFixed(1) + ' KB', '| words:', words.length, '| audio entries:', Object.keys(audio).length, '| source:', wordsFile);
