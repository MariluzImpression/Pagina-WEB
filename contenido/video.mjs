// Videos del celular para los Reels, con ffmpeg (gratuito). Encuadra en vertical, pasa el HDR del iPhone
// a colores normales, pone encima el texto animado y conserva el sonido original.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const EXTENSIONES = ['.mov', '.mp4', '.m4v'];
const LIMITE = 6_000_000; // el panel recibe el video en Firestore: hasta 7 partes de 900 KB
const AUDIO = 128_000;
// HDR (HLG o PQ) a SDR: sin esto los videos del iPhone se ven lavados
const TONO = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';

let rutas;
// winget deja ffmpeg en el PATH del usuario, pero la tarea programada puede no verlo hasta reiniciar sesión
export function ffmpeg() {
    if (rutas !== undefined) return rutas;
    const carpetas = (process.env.PATH || '').split(path.delimiter);
    const paquetes = path.join(process.env.LOCALAPPDATA || '', 'Microsoft/WinGet/Packages');
    if (fs.existsSync(paquetes)) for (const p of fs.readdirSync(paquetes).filter(n => /^Gyan\.FFmpeg/i.test(n))) {
        const base = path.join(paquetes, p);
        for (const d of fs.readdirSync(base)) carpetas.push(path.join(base, d, 'bin'));
    }
    const bin = carpetas.find(c => c && fs.existsSync(path.join(c, 'ffmpeg.exe')) && fs.existsSync(path.join(c, 'ffprobe.exe')));
    rutas = bin ? { ffmpeg: path.join(bin, 'ffmpeg.exe'), ffprobe: path.join(bin, 'ffprobe.exe') } : null;
    return rutas;
}

const correr = (exe, args) => execFileSync(exe, args, { maxBuffer: 64e6, timeout: 10 * 60000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const ff = (args) => correr(ffmpeg().ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', ...args]);

export function analizar(ruta) {
    let d;
    try { d = JSON.parse(correr(ffmpeg().ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', ruta]).toString()); }
    catch { throw new Error('video dañado o incompleto; si sigue subiendo a Box, se usará después'); }
    const v = d.streams.find(s => s.codec_type === 'video');
    if (!v) throw new Error('no tiene imagen');
    const giro = Math.abs(Number(v.side_data_list?.find(x => x.rotation !== undefined)?.rotation || v.tags?.rotate || 0)) % 180 === 90;
    const duracion = Number(d.format.duration || v.duration);
    if (!(duracion >= 2)) throw new Error('dura menos de 2 segundos');
    return {
        duracion,
        ancho: giro ? v.height : v.width,
        alto: giro ? v.width : v.height,
        hdr: ['arib-std-b67', 'smpte2084'].includes(v.color_transfer),
        audio: d.streams.some(s => s.codec_type === 'audio')
    };
}

// Cuatro momentos repartidos a lo largo del video; ChatGPT elige uno por número
export const momentos = (info) => [.15, .4, .65, .9].map(f => +(info.duracion * f).toFixed(2));
const color = (info) => info.hdr ? TONO + ',' : '';

// Cuadrícula 2 × 2 con los cuatro momentos, para que ChatGPT vea el video
export function hoja(ruta, info, destino) {
    const t = momentos(info), lado = 480;
    const entradas = t.flatMap(s => ['-ss', String(s), '-i', ruta]);
    const filtros = t.map((_, i) => `[${i}:v]${color(info)}scale=${lado}:${lado}:force_original_aspect_ratio=decrease,pad=${lado}:${lado}:-1:-1:white,setsar=1[m${i}]`).join(';');
    ff([...entradas, '-filter_complex', `${filtros};[m0][m1][m2][m3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0:fill=white`, '-frames:v', '1', '-q:v', '3', destino]);
    return fs.readFileSync(destino);
}

// Un cuadro nítido del video: la foto de la pieza para la TV
export function cuadro(ruta, info, segundo, destino) {
    ff(['-ss', String(segundo), '-i', ruta, '-frames:v', '1', '-vf', `${color(info)}scale='min(2160,iw)':-2:flags=lanczos`, '-q:v', '2', destino]);
    return fs.readFileSync(destino);
}

// Reel 1080 × 1920: el tramo elegido, encuadrado sin bandas, con las capas de texto encima
export function armar(ruta, info, { inicio, segundos, capas, fps = 30, destino }) {
    const log = path.join(path.dirname(destino), 'pasada');
    const pasar = (bits, paso) => {
        const final = paso === 2;
        ff(['-ss', String(inicio), '-t', String(segundos), '-i', ruta,
            '-framerate', String(fps), '-i', path.join(capas, 'capa-%04d.png'),
            ...(info.audio ? [] : ['-f', 'lavfi', '-t', String(segundos), '-i', 'anullsrc=r=48000:cl=stereo']),
            '-filter_complex', `[0:v]${color(info)}scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,fps=${fps},setsar=1[v];[v][1:v]overlay=format=auto,format=yuv420p[o]`,
            '-map', '[o]', ...(final ? ['-map', info.audio ? '0:a:0' : '2:a'] : []), '-t', String(segundos),
            '-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-b:v', String(bits), '-maxrate', String(Math.round(bits * 1.5)), '-bufsize', String(bits * 2),
            '-g', String(fps * 2), '-pass', String(paso), '-passlogfile', log,
            '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
            ...(final
                ? ['-c:a', 'aac', '-b:a', String(AUDIO), '-ar', '48000', '-af', `afade=t=in:d=0.2,afade=t=out:st=${Math.max(0, segundos - 0.6)}:d=0.6`, '-movflags', '+faststart', destino]
                : ['-an', '-f', 'null', 'NUL'])]);
    };
    // Dos pasadas: reparte la calidad para aprovechar todo el tamaño permitido
    let bits = Math.min(10_000_000, Math.floor(LIMITE * 8 * .93 / segundos - AUDIO));
    for (let intento = 0; intento < 3; intento++) {
        pasar(bits, 1);
        pasar(bits, 2);
        const peso = fs.statSync(destino).size;
        if (peso <= LIMITE) break;
        if (intento === 2) throw new Error('El video quedó demasiado pesado.');
        bits = Math.floor(bits * LIMITE / peso * .95);
    }
    for (const f of fs.readdirSync(path.dirname(destino))) if (f.startsWith('pasada')) fs.rmSync(path.join(path.dirname(destino), f), { force: true });
    return fs.readFileSync(destino);
}

// La portada es el último cuadro del Reel, con todo el texto ya en pantalla
export function portada(reel, segundos, destino) {
    ff(['-ss', String(Math.max(0, segundos - 0.3)), '-i', reel, '-frames:v', '1', '-q:v', '2', destino]);
    return fs.readFileSync(destino);
}
