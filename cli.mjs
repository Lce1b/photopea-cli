#!/usr/bin/env node
/**
 * photopea-cli — Control Photopea from the terminal.
 *
 * USAGE
 *   node cli.mjs [command]          Run a command
 *   node cli.mjs                    Enter interactive REPL (no args)
 *
 * HIGH-LEVEL COMMANDS (no Photopea JS needed)
 *   layers               List all layers (idx, name, visibility, blend, opacity)
 *   info                 Show document size, DPI, layer count
 *   hide    <idx>        Hide a layer
 *   show    <idx>        Show a layer
 *   toggle  <idx>        Toggle layer visibility
 *   dup     <idx>        Duplicate a layer
 *   del     <idx>        Delete a layer
 *   blend   <idx> <mode> Set blend mode (normal/multiply/screen/overlay/soft_light/etc)
 *   opacity <idx> <0-100> Set layer opacity
 *   rename  <idx> <name> Rename a layer
 *   text    <content>    Add a text layer
 *           --size N  --font F  --color R G B  --pos X Y
 *   export  <fmt>        Export as jpg/png/psd/svg/webp/pdf
 *           -o file.ext  Save to file
 *   undo / redo          Undo or redo
 *
 * RAW SCRIPT
 *   node cli.mjs exec "<Photopea JS>"   Execute raw Photopea script
 *   node cli.mjs exec -f script.js       Execute from file
 *   node cli.mjs "app.echoToOE('hi')"   Bare script (auto-detected)
 *
 * OTHER
 *   node cli.mjs health                 Check server status
 *   node cli.mjs watch <file>           Watch file, run on change
 */

import { createInterface } from 'readline';
import { readFileSync, writeFileSync, watch } from 'fs';

const PORT = process.env.PHOTOPEA_PORT || '9877';
const BASE = `http://127.0.0.1:${PORT}`;

// ── HTTP helpers ──────────────────────────────────────────────

async function exec(script, timeout) {
  const body = { script };
  if (timeout) body.timeout = timeout;
  const res = await fetch(`${BASE}/exec`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data;
}

async function health() {
  const r = await fetch(`${BASE}/health`);
  return r.json();
}

// ── Photopea JS generators (high-level → raw JS) ─────────────

const PHOTOPEA_JS = {
  layers: `var d=app.activeDocument;var ls=[];for(var i=0;i<d.artLayers.length;i++){var l=d.artLayers[i];ls.push(i+': '+l.name+' ['+(l.visible?'v':'h')+'] blend='+(l.blendMode||'normal')+' opacity='+l.opacity);}app.echoToOE(ls.join('\\n'));`,

  info: `var d=app.activeDocument;app.echoToOE('size: '+d.width+'×'+d.height+'  dpi: '+d.resolution+'  layers: '+d.artLayers.length+'  mode: '+d.mode);`,

  hide(idx) { return `app.activeDocument.artLayers[${idx}].visible=false;app.echoToOE('layer ${idx} hidden');`; },
  show(idx) { return `app.activeDocument.artLayers[${idx}].visible=true;app.echoToOE('layer ${idx} shown');`; },
  toggle(idx) {
    return `var l=app.activeDocument.artLayers[${idx}];l.visible=!l.visible;app.echoToOE('layer ${idx} '+(l.visible?'shown':'hidden'));`;
  },
  dup(idx) { return `app.activeDocument.artLayers[${idx}].duplicate();app.echoToOE('layer ${idx} duplicated');`; },
  del(idx) { return `var l=app.activeDocument.artLayers[${idx}];l.remove();app.echoToOE('layer ${idx} removed');`; },
  blend(idx, mode) {
    const map = { normal:'NORMAL', multiply:'MULTIPLY', screen:'SCREEN', overlay:'OVERLAY',
      soft_light:'SOFT_LIGHT', hard_light:'HARD_LIGHT', color_dodge:'COLOR_DODGE',
      color_burn:'COLOR_BURN', darken:'DARKEN', lighten:'LIGHTEN', difference:'DIFFERENCE',
      exclusion:'EXCLUSION', hue:'HUE', saturation:'SATURATION', color:'COLOR', luminosity:'LUMINOSITY' };
    const m = map[mode.toLowerCase()] || mode.toUpperCase();
    return `app.activeDocument.artLayers[${idx}].blendMode=BlendMode.${m};app.echoToOE('layer ${idx} blend→${m}');`;
  },
  opacity(idx, val) { return `app.activeDocument.artLayers[${idx}].opacity=${val};app.echoToOE('layer ${idx} opacity→${val}');`; },
  rename(idx, name) { return `app.activeDocument.artLayers[${idx}].name='${name.replace(/'/g,"\\'")}';app.echoToOE('layer ${idx} renamed→${name}');`; },

  text(content, opts = {}) {
    const size = opts.size || 72, font = opts.font || 'SimSun';
    const c = opts.color || [255, 255, 255];
    const px = opts.pos ? opts.pos[0] : 100, py = opts.pos ? opts.pos[1] : 100;
    return `var d=app.activeDocument;var l=d.artLayers.add();l.kind=LayerKind.TEXT;l.name='${content.replace(/'/g,"\\'").substring(0,20)}';var t=l.textItem;t.contents='${content.replace(/'/g,"\\'")}';t.size=${size};t.font='${font.replace(/'/g,"\\'")}';t.color=new SolidColor();t.color.rgb.red=${c[0]};t.color.rgb.green=${c[1]};t.color.rgb.blue=${c[2]};t.position=[${px},${py}];app.echoToOE('text added: ${content.substring(0,30)}');`;
  },

  export_(fmt) { return `app.activeDocument.saveToOE('${fmt}');`; },
  undo: `app.activeDocument.undo();app.echoToOE('undo');`,
  redo: `app.activeDocument.redo();app.echoToOE('redo');`,
};

// ── Parsing helpers ──────────────────────────────────────────

function looksLikeJS(input) {
  return /^(app\.|var\s|function\s|if\s|for\s|while\s|let\s|const\s|d\.|this\.|\/\/|\/\*)/.test(input.trim());
}

function parseColor(s) {
  const parts = s.split(/\s+/).map(Number);
  if (parts.length === 3 && parts.every(n => !isNaN(n) && n >= 0 && n <= 255)) return parts;
  // Named colors
  const named = { red:[255,0,0], green:[0,255,0], blue:[0,0,255],
    white:[255,255,255], black:[0,0,0], yellow:[255,255,0],
    cyan:[0,255,255], magenta:[255,0,255], orange:[255,165,0],
    gray:[128,128,128], pink:[255,192,203] };
  return named[s.toLowerCase()] || null;
}

function parseArgs(args) {
  const opts = {}, leftover = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--size' || args[i] === '-s') opts.size = parseInt(args[++i]);
    else if (args[i] === '--font' || args[i] === '-f') opts.font = args[++i];
    else if (args[i] === '--color' || args[i] === '-c') opts.color = parseColor(args[++i] || '');
    else if (args[i] === '--pos' || args[i] === '-p') opts.pos = [parseInt(args[++i]), parseInt(args[++i])];
    else if (args[i] === '--output' || args[i] === '-o') opts.output = args[++i];
    else leftover.push(args[i]);
  }
  return { opts, args: leftover };
}

// ── Command dispatcher ───────────────────────────────────────

async function run(args) {
  if (!args.length) return { mode: 'repl' };

  // health
  if (args[0] === 'health') {
    return { text: JSON.stringify(await health(), null, 2) };
  }

  // exec (raw script)
  if (args[0] === 'exec') {
    let script;
    if (args[1] === '-f') script = readFileSync(args[2], 'utf-8');
    else script = args.slice(1).join(' ');
    return await exec(script);
  }

  // watch
  if (args[0] === 'watch') {
    const file = args[1];
    if (!file) throw new Error('watch needs a file path: node cli.mjs watch script.js');
    return { mode: 'watch', file };
  }

  // High-level commands
  if (args[0] === 'layers')     return await exec(PHOTOPEA_JS.layers);
  if (args[0] === 'info')       return await exec(PHOTOPEA_JS.info);
  if (args[0] === 'hide')       return await exec(PHOTOPEA_JS.hide(parseInt(args[1])));
  if (args[0] === 'show')       return await exec(PHOTOPEA_JS.show(parseInt(args[1])));
  if (args[0] === 'toggle')     return await exec(PHOTOPEA_JS.toggle(parseInt(args[1])));
  if (args[0] === 'dup')        return await exec(PHOTOPEA_JS.dup(parseInt(args[1])));
  if (args[0] === 'del')        return await exec(PHOTOPEA_JS.del(parseInt(args[1])));
  if (args[0] === 'blend')      return await exec(PHOTOPEA_JS.blend(parseInt(args[1]), args[2]));
  if (args[0] === 'opacity')    return await exec(PHOTOPEA_JS.opacity(parseInt(args[1]), parseInt(args[2])));
  if (args[0] === 'rename')     return await exec(PHOTOPEA_JS.rename(parseInt(args[1]), args[2]));
  if (args[0] === 'undo')       return await exec(PHOTOPEA_JS.undo);
  if (args[0] === 'redo')       return await exec(PHOTOPEA_JS.redo);

  if (args[0] === 'text') {
    const { opts, args: rest } = parseArgs(args.slice(1));
    if (!rest.length) throw new Error('text needs content: node cli.mjs text "hello world"');
    return await exec(PHOTOPEA_JS.text(rest.join(' '), opts));
  }

  if (args[0] === 'export') {
    const { opts, args: rest } = parseArgs(args.slice(1));
    const fmt = rest[0] || 'png';
    const result = await exec(PHOTOPEA_JS.export_(fmt));
    if (result.file && opts.output) {
      writeFileSync(opts.output, Buffer.from(result.file));
      return { text: `Saved ${result.file.length} bytes → ${opts.output}` };
    }
    if (result.file) {
      const fn = `export.${fmt === 'jpg' ? 'jpg' : fmt}`;
      writeFileSync(fn, Buffer.from(result.file));
      return { text: `Saved ${result.file.length} bytes → ${fn}` };
    }
    return result;
  }

  // Bare raw script (auto-detected)
  if (looksLikeJS(args.join(' '))) {
    return await exec(args.join(' '));
  }

  // Unknown — try as raw script
  return await exec(args.join(' '));
}

// ── REPL ──────────────────────────────────────────────────────

function startRepl() {
  const rl = createInterface({ input: process.stdin, output: process.stdout,
    prompt: '\x1b[36mpe>\x1b[0m ', terminal: true });

  console.log('\x1b[2mPhotopea CLI REPL — type a command or > for raw JS. .help for list.\x1b[0m');

  const history = [];
  let histIdx = 0;

  rl.prompt();

  rl.on('line', async (line) => {
    const input = line.trim();
    if (!input) { rl.prompt(); return; }

    // REPL meta-commands
    if (input === '.help' || input === '.h') {
      console.log(`\x1b[33mCommands:\x1b[0m  layers  info  hide/show/toggle <n>  dup/del <n>  blend <n> <mode>  opacity <n> <val>  rename <n> <name>  text "..." [--size N] [--font F] [--color R G B] [--pos X Y]  export <fmt> [-o file]  undo  redo`);
      console.log(`\x1b[33mRaw JS:\x1b[0m   > app.echoToOE('hi');`);
      console.log(`\x1b[33mMeta:\x1b[0m    .help  .health  .exit`);
      rl.prompt(); return;
    }
    if (input === '.exit' || input === '.q') { console.log('bye'); process.exit(0); }
    if (input === '.health') {
      try { console.log(JSON.stringify(await health(), null, 2)); } catch(e) { console.error('ERR:', e.message); }
      rl.prompt(); return;
    }

    history.push(input); histIdx = history.length;

    try {
      let result;
      // Raw JS mode: starts with >
      if (input.startsWith('>')) {
        result = await exec(input.substring(1).trim());
      } else if (looksLikeJS(input)) {
        result = await exec(input);
      } else {
        // Treat as high-level command
        result = await run(input.split(/\s+/));
      }
      if (result.text) console.log(result.text);
      else if (result.file) {
        const fn = 'export.' + (result.file[0] === 0xFF ? 'jpg' : 'png');
        writeFileSync(fn, Buffer.from(result.file));
        console.log(`\x1b[32mSaved ${result.file.length}B → ${fn}\x1b[0m`);
      } else console.log('\x1b[2mOK\x1b[0m');
    } catch (e) {
      console.error('\x1b[31mERR:\x1b[0m', e.message);
    }
    rl.prompt();
  });

  // Readline key bindings for history
  process.stdin.on('keypress', (s, key) => {
    if (key && key.name === 'up') { if (histIdx > 0) { histIdx--; rl.write(null, { ctrl: true, name: 'u' }); rl.write(history[histIdx]); } }
    if (key && key.name === 'down') { if (histIdx < history.length - 1) { histIdx++; rl.write(null, { ctrl: true, name: 'u' }); rl.write(history[histIdx]); } else { histIdx = history.length; rl.write(null, { ctrl: true, name: 'u' }); } }
  });

  rl.on('close', () => process.exit(0));
}

// ── Watch mode ────────────────────────────────────────────────

function startWatch(file) {
  console.error(`\x1b[33mWatching ${file} — Ctrl+C to stop\x1b[0m`);
  let running = false;

  async function trigger() {
    if (running) return;
    running = true;
    try {
      const script = readFileSync(file, 'utf-8').trim();
      if (!script) { running = false; return; }
      console.error(`\x1b[2m[${new Date().toLocaleTimeString()}]\x1b[0m executing...`);
      const result = await exec(script);
      if (result.text) console.log(result.text);
      else if (result.file) {
        const fn = 'export.png';
        writeFileSync(fn, Buffer.from(result.file));
        console.log(`\x1b[32mSaved ${result.file.length}B → ${fn}\x1b[0m`);
      } else console.log('\x1b[2mOK\x1b[0m');
    } catch (e) {
      console.error('\x1b[31mERR:\x1b[0m', e.message);
    }
    running = false;
  }

  watch(file, trigger);
  trigger(); // initial run
}

// ── Main ──────────────────────────────────────────────────────

try {
  const result = await run(process.argv.slice(2));

  if (result.mode === 'repl') {
    // Dynamic import for readline keypress — only in REPL
    const { emitKeypressEvents } = await import('readline');
    emitKeypressEvents(process.stdin);
    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    startRepl();
  } else if (result.mode === 'watch') {
    startWatch(result.file);
  } else if (result.text) {
    console.log(result.text);
  } else if (result.file) {
    const fn = 'export.bin';
    writeFileSync(fn, Buffer.from(result.file));
    console.error(`Saved ${result.file.length} bytes → ${fn}`);
  } else {
    console.log('OK');
  }
} catch (e) {
  console.error('\x1b[31mERROR:\x1b[0m', e.message);
  process.exit(1);
}
