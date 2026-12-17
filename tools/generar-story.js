#!/usr/bin/env node
// Genera la imagen para la historia de Instagram (1080x1920): material-instagram/story-sorteo.png
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright-core');

(async () => {
  const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(f => fs.existsSync(f));
  if (!exe) throw new Error('No encontré Edge ni Chrome.');
  const browser = await chromium.launch({ executablePath: exe, headless: true });
  const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
  await page.goto('file:///' + path.join(__dirname, 'story', 'story.html').replace(/\\/g, '/'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const out = path.join(__dirname, '..', 'material-instagram', 'story-sorteo.png');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  await browser.close();
  console.log('✔ ' + out);
})().catch(e => { console.error('✖', e.message); process.exit(1); });
