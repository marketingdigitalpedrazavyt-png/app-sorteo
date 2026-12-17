'use strict';
// Genera un video vertical (1080x1920, MP4/H.264) con la animación real de la página y el ganador del sorteo.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright-core');

const PUBLIC = path.join(__dirname, '..', '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

function buscarNavegador() {
  const c = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'
  ].find(f => fs.existsSync(f));
  if (!c) throw new Error('No encontré Edge ni Chrome en esta PC para grabar el video.');
  return c;
}

function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args]);
    let err = ''; p.stderr.on('data', d => err += d);
    p.on('error', () => reject(new Error('No encontré ffmpeg instalado en esta PC.')));
    p.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg falló: ' + err.slice(-300))));
  });
}

/* ganador: objeto igual al que se publica en el servidor. opciones: { segundos, salida } */
async function grabarVideo(ganador, { segundos = 8, salida }) {
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sorteo-rec-'));
  const server = http.createServer((q, r) => {
    const p = q.url.split('?')[0];
    const json = o => { r.setHeader('Content-Type', 'application/json'); r.setHeader('Cache-Control', 'no-store'); r.end(JSON.stringify(o)); };
    if (p.endsWith('/functions/ganador')) return json({ ...ganador, publicado: true, locked: false, now: Date.now(), unlockAt: Date.now() });
    if (p.endsWith('/functions/participantes')) return json({ ok: true, participantes: ganador.total, actualizado: new Date().toISOString() });
    const f = path.join(PUBLIC, p === '/' ? 'index.html' : p);
    if (!f.startsWith(PUBLIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.writeHead(404).end();
    r.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); r.end(fs.readFileSync(f));
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const port = server.address().port;

  let browser;
  try {
    browser = await chromium.launch({ executablePath: buscarNavegador(), headless: true });
    // 540x960 a doble densidad = 1080x1920 píxeles reales, con el diseño de celular
    const ctx = await browser.newContext({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);

    // Captura de cuadros: cada vez que la pantalla cambia, el navegador entrega una imagen con su hora
    const frames = [];
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      frames.push({ t: metadata.timestamp, data });
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => { });
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });

    await page.goto(`http://127.0.0.1:${port}/?grabar=1&t=${segundos}`);
    await page.waitForSelector('#winner:not([hidden])', { timeout: (segundos + 60) * 1000 });
    await page.waitForTimeout(7000);               // se queda mostrando al ganador con el confeti
    await cdp.send('Page.stopScreencast');
    if (frames.length < 10) throw new Error('No se capturaron cuadros.');

    // Armado del video: cada cuadro dura hasta que llega el siguiente
    const list = [];
    frames.forEach((f, i) => {
      const name = `f${String(i).padStart(6, '0')}.jpg`;
      fs.writeFileSync(path.join(tmp, name), Buffer.from(f.data, 'base64'));
      const dur = i < frames.length - 1 ? Math.max(frames[i + 1].t - f.t, 0.001) : 1 / 30;
      list.push(`file '${name}'`, `duration ${dur.toFixed(5)}`);
    });
    list.push(`file 'f${String(frames.length - 1).padStart(6, '0')}.jpg'`); // el último cuadro se repite por una limitación del formato
    fs.writeFileSync(path.join(tmp, 'lista.txt'), list.join('\n'));
    fs.mkdirSync(path.dirname(salida), { recursive: true });
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'lista.txt'),
      '-vf', 'fps=30,scale=1080:1920,format=yuv420p', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart', '-an', salida]);
  } finally {
    if (browser) await browser.close().catch(() => { });
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return salida;
}

module.exports = { grabarVideo };
