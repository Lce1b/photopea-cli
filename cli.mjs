#!/usr/bin/env node
/**
 * photopea-cli — Send scripts to Photopea, print results.
 *
 *   node cli.mjs exec "<script>"        Run script
 *   node cli.mjs exec -f script.js      Run script from file
 *   node cli.mjs health                 Check server status
 *
 * Requires: server.mjs running, browser open at http://127.0.0.1:9877
 */
const PORT = '9877', BASE = `http://127.0.0.1:${PORT}`;

async function exec(script) {
  const res = await fetch(`${BASE}/exec`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ script }) });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data;
}

const args = process.argv.slice(2);
if (!args.length || args[0] === '--help') {
  console.log(`photopea-cli

  node cli.mjs health
  node cli.mjs exec "<script>"
  node cli.mjs exec -f script.js`);
  process.exit(0);
}

(async () => {
  try {
    if (args[0] === 'health') {
      const r = await fetch(`${BASE}/health`);
      console.log(JSON.stringify(await r.json(), null, 2));
    } else if (args[0] === 'exec') {
      const script = args[1] === '-f' ? require('fs').readFileSync(args[2], 'utf-8') : args.slice(1).join(' ');
      const r = await exec(script);
      if (r.file) {
        const out = args.includes('-o') ? args[args.indexOf('-o')+1] : 'export.bin';
        require('fs').writeFileSync(out, Buffer.from(r.file));
        console.error(`Saved ${r.file.length} bytes to ${out}`);
      } else if (r.text) console.log(r.text);
      else console.log('OK');
    } else {
      const r = await exec(args.join(' '));
      if (r.text) console.log(r.text);
      else console.log('OK');
    }
  } catch(e) { console.error('ERROR:', e.message); process.exit(1); }
})();
