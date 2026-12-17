// Monta las piezas sobre la foto real con el navegador instalado (Chrome o Edge), sin programas extra.
// Las piezas usan el mismo diseño animado de la TV y se graban como Reel.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_ARCHIVO = 1_000_000; // Firestore admite 1 MiB por documento
const dormir = (ms) => new Promise(r => setTimeout(r, ms));

// Espera a que la foto esté lista
const LISTO = `<script>window.listo = async () => {
    for (const i of document.images) { try { await i.decode(); } catch { return 'imagen ilegible'; } }
    return 'ok';
}</script>`;

export const previa = (foto) => `<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;background:#fff}img{width:100vw;height:100vh;object-fit:contain}</style><img src="${foto}">${LISTO}`;

// La pieza es la misma que dibuja la TV: pieza-animada.js
const web = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const paraScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const hojaPieza = (datos, opciones) => `<!DOCTYPE html><html lang="es"><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;800&display=swap" rel="stylesheet">
<style>body{margin:0}#c{position:relative;width:100vw;height:100vh}</style><div id="c"></div><script>${web('pieza-animada.js')}</script>
<script>window.listo = async () => {
    window.pieza = await PiezaAnimada.montar(document.getElementById('c'), ${paraScript(datos)}, { ...${paraScript(opciones)}, pausada: true });
    pieza.ir(${opciones.segundos * 1000});
    return pieza.cabe ? 'ok' : 'el texto no cabe';
};</script></html>`;

// Convierte los cuadros en un MP4 (H.264) con el codificador del propio navegador
const hojaVideo = () => `<!DOCTYPE html><meta charset="utf-8"><script>${web('contenido/node_modules/mp4-muxer/build/mp4-muxer.js')}</script><script>
let mux, cod, fallo;
async function iniciar(width, height, framerate, bitrate) {
    const config = { codec: 'avc1.640028', width, height, framerate, bitrate, latencyMode: 'quality' };
    if (!window.VideoEncoder || !(await VideoEncoder.isConfigSupported(config)).supported) return 'este navegador no puede crear el video';
    mux = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width, height, frameRate: framerate }, fastStart: 'in-memory' });
    cod = new VideoEncoder({ output: (t, m) => mux.addVideoChunk(t, m), error: e => { fallo = e.message; } });
    cod.configure(config);
    return 'ok';
}
async function cuadro(b64, i, fps) {
    const img = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + b64)).blob());
    const f = new VideoFrame(img, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
    cod.encode(f, { keyFrame: i % (fps * 2) === 0 });
    f.close(); img.close();
    while (cod.encodeQueueSize > 4) await new Promise(r => cod.addEventListener('dequeue', r, { once: true }));
    return fallo || 'ok';
}
async function terminar() {
    await cod.flush(); mux.finalize();
    if (fallo) throw new Error(fallo);
    return mux.target.buffer.byteLength;
}
// Sale por partes: un solo mensaje de varios MB corta la conexión con el navegador
function parte(desde, hasta) {
    let t = '';
    for (const b of new Uint8Array(mux.target.buffer).subarray(desde, hasta)) t += String.fromCharCode(b);
    return btoa(t);
}
window.listo = async () => 'ok';</script>`;

export async function abrirNavegador() {
    const exe = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
        .flatMap(b => [path.join(b, 'Google/Chrome/Application/chrome.exe'), path.join(b, 'Microsoft/Edge/Application/msedge.exe')])
        .find(f => fs.existsSync(f));
    if (!exe) throw new Error('No encontré Chrome ni Edge en este computador.');
    const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'contenido-'));
    const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, '--no-first-run', '--hide-scrollbars',
        '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
    const cdp = (method, params = {}, sessionId) => new Promise((si, no) => {
        const id = ++n;
        const reloj = setTimeout(() => { espera.delete(id); no(new Error(`El navegador dejó de responder (${method} ${(params.expression || '').slice(0, 40)}).`)); }, 60000);
        const al = (f) => (x) => { clearTimeout(reloj); f(x); };
        espera.set(id, { si: al(si), no: al(no) });
        ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
    async function pestana() {
        const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
        const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
        return (m, d) => cdp(m, d, sessionId);
    }
    const principal = await pestana();

    async function abrir(p, html, width, height, deviceScaleFactor = 1) {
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
    }

    // Devuelve el JPG con la mejor calidad que quepa, o null si ninguna cabe
    async function captura(html, width, height, escala, calidades, p = principal) {
        if (html) await abrir(p, html, width, height, escala);
        for (const quality of calidades) {
            const b = Buffer.from((await p('Page.captureScreenshot', { format: 'jpeg', quality })).data, 'base64');
            if (b.length <= MAX_ARCHIVO) return b;
        }
        return null;
    }

    async function medir(foto) {
        await abrir(principal, previa(foto), 100, 100);
        const [ancho, alto] = await correr(principal, '[document.images[0].naturalWidth, document.images[0].naturalHeight]');
        return { ancho, alto };
    }

    const correr = async (p, expression) => {
        const r = await p('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error('No se pudo crear el video: ' + (r.exceptionDetails.exception?.description || '').slice(0, 200));
        return r.result.value;
    };

    // Graba la pieza cuadro a cuadro: sale igual de fluida aunque el computador sea lento
    async function grabar(datos, { width = 1080, height = 1920, fps = 30, segundos = 9, ...opciones }) {
        await abrir(principal, hojaPieza(datos, { ...opciones, segundos }), width, height);
        const portada = await captura(null, 0, 0, 0, [90, 80, 70]);
        const estudio = await pestana();
        await abrir(estudio, hojaVideo(), 300, 300);
        await principal('Page.bringToFront'); // el navegador no dibuja las pestañas ocultas
        const bien = (x) => { if (x !== 'ok') throw new Error('No se pudo crear el video: ' + x); };
        bien(await correr(estudio, `iniciar(${width},${height},${fps},5000000)`));
        for (let i = 0; i < fps * segundos; i++) {
            await correr(principal, `pieza.ir(${i * 1000 / fps});new Promise(r=>requestAnimationFrame(()=>r('ok')))`);
            const { data } = await principal('Page.captureScreenshot', { format: 'jpeg', quality: 95 });
            bien(await correr(estudio, `cuadro('${data}',${i},${fps})`));
        }
        const largo = await correr(estudio, 'terminar()'), partes = [];
        for (let i = 0; i < largo; i += 600000) partes.push(Buffer.from(await correr(estudio, `parte(${i},${i + 600000})`), 'base64'));
        return { portada, video: Buffer.concat(partes) };
    }

    // Para los videos: graba solo el texto animado, cuadro a cuadro y con fondo transparente, en PNG numerados
    async function capas(datos, carpeta, { width = 1080, height = 1920, fps = 30, segundos = 9, ...opciones }) {
        await abrir(principal, hojaPieza({ ...datos, sobreVideo: true }, { ...opciones, segundos }), width, height);
        await principal('Page.bringToFront');
        await principal('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
        try {
            const total = Math.round(fps * segundos);
            for (let i = 0; i < total; i++) {
                await correr(principal, `pieza.ir(${i * 1000 / fps});new Promise(r=>requestAnimationFrame(()=>r('ok')))`);
                const { data } = await principal('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(carpeta, `capa-${String(i).padStart(4, '0')}.png`), Buffer.from(data, 'base64'));
            }
            return total;
        } finally { await principal('Emulation.setDefaultBackgroundColorOverride', {}); }
    }

    async function cerrar() {
        const fin = proc.exitCode === null ? new Promise(r => proc.once('exit', r)) : null;
        cdp('Browser.close').catch(() => {});
        espera.forEach(x => x.si());
        await Promise.race([fin, dormir(5000)]);
        ws.close();
        if (proc.exitCode === null) proc.kill();
        try { fs.rmSync(perfil, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* es temporal y Windows aún lo usa */ }
    }
    return { captura, medir, grabar, capas, cerrar };
}
