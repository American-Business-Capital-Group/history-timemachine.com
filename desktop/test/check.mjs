// Starts the installed app the way a player does, plays some turns, closes it, opens it again.
// node test/check.mjs "<path to the app's program>" <folder for pictures>
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [exe, shots] = process.argv.slice(2); fs.mkdirSync(shots, { recursive: true }); const tag = process.platform; const data = fs.mkdtempSync(path.join(os.tmpdir(), 'htm-'));
const wait = ms => new Promise(r => setTimeout(r, ms)); let bad = 0; const ok = (name, v, more = '') => { console.log(`${v ? 'ok  ' : 'FAIL'} ${name} ${more}`); if (!v) bad++; };
async function run(port) {
  const p = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${data}`, ...(process.platform === 'darwin' ? [] : ['--use-angle=swiftshader']), '--ignore-gpu-blocklist', ...(process.env.APP_ARGS || '').split(' ').filter(Boolean)], { stdio: ['ignore', 'inherit', 'inherit'] });
  const gone = new Promise(r => p.on('exit', c => r(c))); let page = null;
  for (let i = 0; i < 90 && !page; i++) { await wait(1000); try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { /* still starting */ } }
  if (!page) throw Error('the app did not open a window');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, n) => { ws.onopen = r; ws.onerror = n; }); let id = 0; const pend = {}, errors = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text); };
  const send = (method, params = {}) => new Promise(r => { pend[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const js = async code => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result.exceptionDetails) throw Error(r.result.exceptionDetails.exception?.description || 'script'); return r.result.result.value; };
  const until = async (code, s = 120) => { for (let i = 0; i < s * 2; i++) { if (await js(`return !!(${code})`)) return true; await wait(500); } return false; };
  const pic = async n => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(shots, `${tag}-${n}.png`), Buffer.from(r.result.data, 'base64')); };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); return { p, gone, js, until, pic, errors, send };
}
{
  const a = await run(9411); ok('title screen opens', await a.until("window.HTM && HTM.mode === 'title'")); await wait(3000); await a.pic('1-title');
  ok("address is the app's own", (await a.js('return location.origin')) === 'htm://game'); ok('the page has no access to the computer', await a.js("return typeof require === 'undefined' && typeof process === 'undefined'"));
  ok('no download link inside the app', !(await a.js("return document.querySelector('#title').textContent.includes('desktop app')")));
  ok('nothing goes to the internet', await a.js("try { await fetch('https://history-timemachine.com/'); return false } catch { return true }")); a.errors.length = 0;
  await a.js("document.querySelector('[data-a=new]').click()"); await wait(800); await a.js("document.querySelector('[data-a=begin]').click()"); await wait(1500); const y0 = await a.js('return HTM.sim.year'); await a.js("document.querySelector('#dlg .opt').click()");
  for (let i = 0; i < 160 && (await a.js('return HTM.sim.turn')) < 6; i++) { await a.js("const o = document.querySelector('#dlg .opt'); if (o) o.click(); else dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))"); await wait(350); }
  const t = await a.js('return HTM.sim.turn'), y1 = await a.js('return HTM.sim.year'); ok('turns pass', t >= 6 && y1 > y0, `turn ${t}, ${y0} to ${y1}`); await wait(1500); await a.pic('2-play');
  ok('the soundtrack is there and its recordings can be played', await a.js("const M = HTM.snd.music; if (!M.load()) return false; const s = M.by.get('hurrian'); await M.ready(s, new OfflineAudioContext(2, 32000, 32000)); return M.songs.length > 150 && [...new Set(s.tr.map(t => t[0]))].every(i => M.buf.has(i) && M.buf.get(i).every(q => q.b.duration > .1))"));
  await a.js("const d = document.querySelector('#dlg .opt'); if (d) d.click(); document.querySelector('[data-a=menu]').click()"); await wait(500); await a.js("window.__saved = 0; new MutationObserver(() => { if (/World saved/.test(document.body.textContent)) window.__saved = 1; }).observe(document.body, { childList: true, subtree: true, characterData: true })"); await a.until("document.querySelector('[data-a=save]')", 30); await a.js("document.querySelector('[data-a=save]').click()"); ok('the world is saved', await a.until('window.__saved', 90)); await wait(2500);
  ok('no errors', !a.errors.length, a.errors.slice(0, 3).join(' | ')); a.send('Browser.close'); const code = await Promise.race([a.gone, wait(20000).then(() => 'still open')]); ok('closes cleanly', code === 0, String(code)); if (code === 'still open') a.p.kill();
}
await wait(2000);
{
  const a = await run(9412); await a.until("window.HTM && HTM.mode === 'title'"); await wait(2500); const c = await a.js("const b = document.querySelector('#cont'); return b.classList.contains('hide') ? '' : b.textContent"); ok('the saved world is there after a restart', /^Continue: /.test(c), c); await a.pic('3-again');
  await a.js("document.querySelector('#cont').click()"); ok('and opens', await a.until("HTM.mode === 'play' && HTM.sim.turn >= 6", 150)); a.send('Browser.close'); if (await Promise.race([a.gone, wait(20000).then(() => 'still open')]) === 'still open') a.p.kill();
}
console.log(bad ? `${bad} checks failed` : 'every check passed'); process.exit(bad ? 1 : 0);
