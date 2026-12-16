// Monta las piezas sobre la foto real con el navegador instalado (Chrome o Edge), sin programas extra.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_ARCHIVO = 1_000_000; // Firestore admite 1 MiB por documento
export const COLORES = { rosa: '#FF007F', azul: '#00BFFF', amarillo: '#FFF000', naranja: '#FF8C00' };
const escapar = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const dormir = (ms) => new Promise(r => setTimeout(r, ms));

// Espera fotos y letra, y reduce el texto si no cabe
const LISTO = `<script>window.listo = async () => {
    for (const i of document.images) { try { await i.decode(); } catch { return 'imagen ilegible'; } }
    await document.fonts.ready;
    const t = document.querySelector('.texto');
    if (!t) return 'ok';
    // El recuadro toma la forma de la foto para no recortarla ni dejar franjas
    const caja = document.querySelector('.foto'), i = caja.querySelector('img'), tv = innerWidth > innerHeight;
    const borde = caja.offsetWidth - caja.clientWidth, forma = i.naturalWidth / i.naturalHeight;
    const medida = tv ? (innerHeight - borde) * forma : (innerWidth - borde) / forma;
    caja.style.flexBasis = Math.round(Math.min(medida + borde, (tv ? innerWidth : innerHeight) * .62)) + 'px';
    let s = 136;
    while ((t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1) && s > 55) { s -= 3; t.style.setProperty('--s', s / 100); }
    return s > 55 ? 'ok' : 'el texto no cabe';
}</script>`;

export const previa = (foto) => `<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;background:#fff}img{width:100vw;height:100vh;object-fit:contain}</style><img src="${foto}">${LISTO}`;

export function pieza({ foto, logo, titular, apoyo, precio, color, estilo, tv }) {
    const invertida = estilo === 'invertida';
    const marco = estilo === 'marco';
    const direccion = (tv ? 'row' : 'column') + (invertida ? '-reverse' : '');
    const lado = tv ? (invertida ? 'right' : 'left') : (invertida ? 'bottom' : 'top');
    return `<!DOCTYPE html><html lang="es"><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;800&display=swap" rel="stylesheet">
<style>
* { box-sizing: border-box; margin: 0; }
body { width: 100vw; height: 100vh; overflow: hidden; display: flex; flex-direction: ${direccion}; background: #050505; color: #fff; font-family: Montserrat, Arial, sans-serif; }
.foto { position: relative; overflow: hidden; flex: 0 0 62%; background: ${color}; ${marco ? `border: ${tv ? 28 : 24}px solid ${color};` : ''} }
.foto img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.texto { --s: 1; flex: 1; min-width: 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: center; gap: calc(${tv ? 30 : 20}px * var(--s)); padding: ${tv ? '90px 84px' : '36px 64px'}; ${marco ? '' : `border-${lado}: 14px solid ${color};`} }
h1 { font-weight: 800; line-height: 1.06; letter-spacing: -.02em; text-wrap: balance; font-size: calc(${tv ? 92 : 84}px * var(--s)); }
p { font-weight: 500; line-height: 1.32; color: #e6e6e6; text-wrap: pretty; font-size: calc(${tv ? 42 : 37}px * var(--s)); }
.precio { align-self: flex-start; background: ${color}; color: ${color === COLORES.rosa ? '#fff' : '#050505'}; font-weight: 800; padding: .22em .6em; font-size: calc(${tv ? 56 : 40}px * var(--s)); }
.pie { display: flex; align-items: center; justify-content: space-between; gap: 28px; ${tv ? 'flex-wrap: wrap; margin-top: 24px;' : ''} }
.pie img { height: ${tv ? 92 : 62}px; }
.pie span { font-weight: 600; white-space: nowrap; font-size: ${tv ? 36 : 28}px; }
</style>
<div class="foto"><img src="${foto}"></div>
<div class="texto"><h1>${escapar(titular)}</h1><p>${escapar(apoyo)}</p>${precio ? `<div class="precio">${escapar(precio)}</div>` : ''}
<div class="pie"><img src="${logo}"><span>WhatsApp 302 609 3879</span></div></div>${LISTO}</html>`;
}

export async function abrirNavegador() {
    const exe = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
        .flatMap(b => [path.join(b, 'Google/Chrome/Application/chrome.exe'), path.join(b, 'Microsoft/Edge/Application/msedge.exe')])
        .find(f => fs.existsSync(f));
    if (!exe) throw new Error('No encontré Chrome ni Edge en este computador.');
    const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'contenido-'));
    const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
    const url = await new Promise((si, no) => {
        let t = '';
        const reloj = setTimeout(() => { proc.kill(); no(new Error('El navegador no abrió a tiempo.')); }, 30000);
        proc.stderr.on('data', d => { t += d; const m = t.match(/ws:\/\/\S+/); if (m) { clearTimeout(reloj); si(m[0]); } });
        proc.on('error', no);
    });
    const ws = new WebSocket(url);
    await new Promise((si, no) => { ws.onopen = si; ws.onerror = () => no(new Error('No se pudo controlar el navegador.')); });
    let n = 0;
    const espera = new Map();
    ws.onmessage = (e) => {
        const m = JSON.parse(e.data), p = espera.get(m.id);
        if (!p) return;
        espera.delete(m.id);
        m.error ? p.no(new Error(m.error.message)) : p.si(m.result);
    };
    const cdp = (method, params = {}, sessionId) => new Promise((si, no) => { const id = ++n; espera.set(id, { si, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
    const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
    const p = (m, d) => cdp(m, d, sessionId);

    // Devuelve el JPG con la mejor calidad que quepa, o null si ninguna cabe
    async function captura(html, width, height, deviceScaleFactor, calidades) {
        await p('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
        const marca = String(++n), archivo = path.join(perfil, `pieza-${marca}.html`);
        fs.writeFileSync(archivo, html);
        await p('Page.navigate', { url: pathToFileURL(archivo).href });
        let estado;
        for (let i = 0; i < 300 && !estado; i++) {
            // Mientras cambia de página la consulta puede fallar; se repite
            const r = await p('Runtime.evaluate', { awaitPromise: true, returnByValue: true,
                expression: `location.href.endsWith('pieza-${marca}.html') && document.readyState === 'complete' && window.listo ? window.listo() : ''` }).catch(() => null);
            estado = r?.result?.value;
            if (!estado) await dormir(100);
        }
        fs.rmSync(archivo, { force: true });
        if (estado !== 'ok') throw new Error(estado || 'la imagen tardó demasiado');
        for (const quality of calidades) {
            const b = Buffer.from((await p('Page.captureScreenshot', { format: 'jpeg', quality })).data, 'base64');
            if (b.length <= MAX_ARCHIVO) return b;
        }
        return null;
    }

    async function cerrar() {
        const fin = proc.exitCode === null ? new Promise(r => proc.once('exit', r)) : null;
        cdp('Browser.close').catch(() => {});
        await Promise.race([fin, dormir(5000)]);
        ws.close();
        if (proc.exitCode === null) proc.kill();
        try { fs.rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* es temporal y Windows aún lo usa */ }
    }
    return { captura, cerrar };
}
