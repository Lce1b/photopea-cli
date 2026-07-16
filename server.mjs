#!/usr/bin/env node
/**
 * photopea-server — SSE bridge for CLI → Browser → Photopea.
 *
 *   node server.mjs              Start on :9877, auto-open browser
 *   node server.mjs 3000         Custom port
 *   node server.mjs 9877 --no-open   Don't auto-open browser
 *
 * Architecture: CLI POST /exec → SSE push → Browser → postMessage → Photopea → POST /result → CLI
 */
import { createServer } from 'http';
import { exec } from 'child_process';

const PORT = parseInt(process.argv[2] || '9877');
const NO_OPEN = process.argv.includes('--no-open');

let jobId = 0;
const waiting = new Map();
const clients = [];

const HTML = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Photopea CLI</title>
<style>*{margin:0;padding:0}html,body,#pe{width:100%;height:100vh;overflow:hidden;background:#1e1e1e}
#pe{border:none}#s{position:fixed;top:8px;right:12px;color:#888;font:11px monospace;z-index:9999;background:#1e1e1e99;padding:4px 8px;border-radius:4px}</style></head><body>
<iframe id="pe" src="https://www.photopea.com#{}"></iframe><div id="s">connecting...</div>
<script>
var I=document.getElementById('pe'),S=document.getElementById('s');
var es=new EventSource('/listen');
es.onmessage=function(e){try{var j=JSON.parse(e.data);if(j.id&&j.script){S.textContent='job #'+j.id;
var msgs=[],done=false,fileBuf=null;
var h=function(ev){if(ev.source!==I.contentWindow)return;
if(ev.data instanceof ArrayBuffer){fileBuf=ev.data;return}
if(ev.data==='done'){done=true;window.removeEventListener('message',h);S.textContent='ready';
var body={id:j.id,text:msgs.join('\\n')||null};
if(fileBuf)body.file=Array.from(new Uint8Array(fileBuf));
fetch('/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).catch(function(){})}
else if(typeof ev.data==='string')msgs.push(ev.data)};
window.addEventListener('message',h);I.contentWindow.postMessage(j.script,'*');
setTimeout(function(){if(!done){window.removeEventListener('message',h);S.textContent='ready';
fetch('/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:j.id,text:msgs.join('\\n')||null,error:'timeout'})}).catch(function(){})}},j.timeout||15000)}}catch(ex){S.textContent='error'}};
es.onopen=function(){S.textContent='ready'};
es.onerror=function(){S.textContent='reconnecting...'};
</script></body></html>`;

const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const u = new URL(req.url, 'http://x');

  // GET / — wrapper page (Photopea iframe + SSE client)
  if (req.method === 'GET' && u.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' });
    res.end(HTML);
    return;
  }

  // GET /listen — SSE stream
  if (req.method === 'GET' && u.pathname === '/listen') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache',
      'Connection': 'keep-alive', 'Access-Control-Allow-Origin': '*' });
    res.write(':ok\n\n');
    clients.push(res);
    req.on('close', () => { const i = clients.indexOf(res); if (i >= 0) clients.splice(i, 1); });
    return;
  }

  // POST /exec — CLI submits script
  if (req.method === 'POST' && u.pathname === '/exec') {
    let body = ''; req.on('data', c => body += c);
    req.on('end', async () => {
      try {
        const { script, timeout } = JSON.parse(body);
        const id = ++jobId;
        console.error('[pe] #' + id + ': ' + script.substring(0, 80).replace(/\n/g, ' '));
        const result = await new Promise((resolve, reject) => {
          const ms = timeout || 300_000;
          const timer = setTimeout(() => { waiting.delete(id); reject(new Error('timeout')); }, ms);
          waiting.set(id, { resolve, timer });
          const msg = `data:${JSON.stringify({ id, script, timeout: ms < 15000 ? ms : 15000 })}\n\n`;
          for (const c of clients) try { c.write(msg); } catch (e) {}
          if (clients.length === 0) { waiting.delete(id); clearTimeout(timer); reject(new Error('no browser connected')); }
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id, ...result }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // POST /result — browser posts result
  if (req.method === 'POST' && u.pathname === '/result') {
    let body = ''; req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const { id, text, error, file } = JSON.parse(body);
        const summary = file ? 'file ' + file.length + 'B' : (text || error || 'ok').substring(0, 60);
        console.error('[pe] #' + id + ': ' + summary);
        const w = waiting.get(id);
        if (w) { waiting.delete(id); clearTimeout(w.timer);
          w.resolve({ text: text || null, error: error || null, file: file || null }); }
        res.writeHead(200); res.end('ok');
      } catch (e) { res.writeHead(400); res.end('bad'); }
    });
    return;
  }

  // GET /health
  if (req.method === 'GET' && u.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', clients: clients.length, jobs: waiting.size }));
    return;
  }

  res.writeHead(404); res.end();
});

server.listen(PORT, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + PORT;
  console.error('[pe] ' + url);

  if (!NO_OPEN) {
    const cmd = process.platform === 'win32'
      ? `start "" "${url}"`
      : process.platform === 'darwin'
        ? `open "${url}"`
        : `xdg-open "${url}"`;
    exec(cmd, () => {});
  }
});
