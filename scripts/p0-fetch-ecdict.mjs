import https from 'node:https';
import fs from 'node:fs';

const url = 'https://ghproxy.net/https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv';
const out = 'data/ecdict.csv';
function attempt(n) {
  return new Promise((res, rej) => {
    https.get(url, r => {
      if (r.statusCode !== 200) { r.resume(); return rej(new Error('status ' + r.statusCode)); }
      const ws = fs.createWriteStream(out);
      let got = 0;
      r.on('data', d => { got += d.length; if (got % (10 * 1024 * 1024) < d.length) console.log('downloaded', (got / 1048576).toFixed(0), 'MB'); });
      r.pipe(ws);
      ws.on('finish', () => { ws.close(); res(got); });
      ws.on('error', rej);
    }).on('error', rej);
  });
}
for (let i = 1; i <= 3; i++) {
  try { const n = await attempt(i); console.log('DONE', n, 'bytes'); process.exit(0); }
  catch (e) { console.log('retry', i, e.message); await new Promise(r => setTimeout(r, 4000)); }
}
console.log('FAILED'); process.exit(1);
