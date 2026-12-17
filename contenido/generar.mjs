// Prepara la propuesta diaria de contenido de IMPRESSION. Guía de uso: README.md
// ChatGPT (por Codex, con la suscripción) elige foto y textos; las piezas se montan aquí
// sobre la foto real. Nunca publica: deja la propuesta pendiente de aprobación.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { conectar, enviar, leerColeccion, leerPropuestas } from './nube.mjs';
import { abrirNavegador, previa } from './diseno.mjs';
import * as video from './video.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DATOS = process.env.CONTENIDO_DATOS || path.join(process.env.LOCALAPPDATA || os.homedir(), 'IMPRESSION-contenido');
const PRECIO_MINIMO = 500; // por debajo suele ser un precio incompleto: no se anuncia
const TAMANO_PARTE = 900_000; // Firestore admite 1 MiB por documento: el video va en partes
const TIPOS = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.heic': 'image/heic', '.heif': 'image/heic' };

const leer = (f, siNo) => {
    try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); }
    catch (e) { if (e.code === 'ENOENT') return siNo; throw new Error(`No se pudo leer ${f}: ${e.message}`); }
};
const guardar = (f, d) => { fs.writeFileSync(f + '.tmp', JSON.stringify(d, null, 2)); fs.renameSync(f + '.tmp', f); };
const pesos = (n) => '$' + Number(n).toLocaleString('es-CO');
const dia = (d = new Date()) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');

// ---------- Fotos ----------
const comoDatos = (b, tipo) => `data:${tipo};base64,${b.toString('base64')}`;

async function bajar(url) {
    if (url.startsWith('data:image/')) return url;
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const tipo = (r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !tipo.startsWith('image/')) throw new Error(`foto no disponible (${r.status})`);
    return comoDatos(Buffer.from(await r.arrayBuffer()), tipo);
}

async function cargarFoto(c, trabajo) {
    if (!c.ruta) return bajar(c.imagen);
    if (c.tipo === 'video') {
        c.info = video.analizar(c.ruta);
        return comoDatos(video.hoja(c.ruta, c.info, path.join(trabajo, 'hoja.jpg')), 'image/jpeg');
    }
    const b = fs.readFileSync(c.ruta), tipo = TIPOS[path.extname(c.ruta).toLowerCase()];
    if (tipo !== 'image/heic') return comoDatos(b, tipo);
    const { default: convertir } = await import('heic-convert'); // formato de fábrica del iPhone
    return comoDatos(Buffer.from(await convertir({ buffer: b, format: 'JPEG', quality: 0.95 })), 'image/jpeg');
}

function fotosDeCarpeta(carpeta) {
    const omitidas = [], conVideo = !!video.ffmpeg();
    const fotos = fs.readdirSync(carpeta, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).flatMap(f => {
        const ruta = path.join(f.parentPath, f.name), ext = path.extname(f.name).toLowerCase();
        const esVideo = video.EXTENSIONES.includes(ext);
        if (esVideo && !conVideo) omitidas.push(f.name);
        if (!TIPOS[ext] && !(esVideo && conVideo)) return [];
        const rel = path.relative(carpeta, ruta).replaceAll('\\', '/');
        return [{ id: 'carpeta/' + rel, nombre: f.name, ruta, fecha: fs.statSync(ruta).mtimeMs, tipo: esVideo ? 'video' : 'foto' }];
    }).sort((a, b) => b.fecha - a.fecha);
    if (omitidas.length) console.log(`Aviso: falta ffmpeg; ${omitidas.length} video(s) no se usan. Ejecuta Instalar.cmd.`);
    return fotos;
}

// ---------- ChatGPT ----------
function preguntar(trabajo, instrucciones, imagenes) {
    const codex = path.join(process.env.APPDATA || '', 'npm/node_modules/@openai/codex/bin/codex.js');
    if (!fs.existsSync(codex)) throw new Error('Falta instalar Codex. Ejecuta Instalar.cmd.');
    const env = { ...process.env };
    // Solo la suscripción: con una clave API en el entorno se cobraría aparte
    for (const k of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']) delete env[k];
    const estado = spawnSync(process.execPath, [codex, 'login', 'status'], { env, encoding: 'utf8' });
    if (!/using ChatGPT/i.test(estado.stdout + estado.stderr)) throw new Error('Falta iniciar sesión de ChatGPT. Ejecuta Instalar.cmd.');
    const salida = path.join(trabajo, 'respuesta.json');
    fs.rmSync(salida, { force: true });
    const r = spawnSync(process.execPath, [codex, 'exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only',
        '-c', 'web_search="live"', '--output-schema', path.join(AQUI, 'esquema.json'), '-o', salida, ...imagenes.flatMap(i => ['-i', i]), '-'],
    { cwd: trabajo, env, input: instrucciones, encoding: 'utf8', timeout: 8 * 60000, maxBuffer: 64e6 });
    const detalle = path.join(trabajo, 'codex.txt');
    fs.writeFileSync(detalle, (r.stdout || '') + (r.stderr || ''));
    if (r.status !== 0 || !fs.existsSync(salida)) throw new Error(`ChatGPT no terminó (${r.error?.code || r.status}). Puede ser el límite de uso; detalle en ${detalle}`);
    return JSON.parse(fs.readFileSync(salida, 'utf8'));
}

// Lo que no se cumpla aquí no llega a la persona que aprueba
export function revisar(r, candidatas, articulos) {
    const fallos = [];
    if (!candidatas.some(c => c.id === r.foto_id)) fallos.push('foto_id no está en la lista de fotos');
    const articulo = articulos.find(a => a.id === r.articulo_id);
    if (r.articulo_id && !articulo) fallos.push('articulo_id no existe');
    if (r.mostrar_precio && !(articulo?.precio >= PRECIO_MINIMO)) fallos.push('mostrar_precio exige un artículo con precio publicado');
    const textos = [r.titular, r.apoyo, r.texto, r.tv_titular, r.tv_apoyo, ...r.etiquetas].join(' \n ');
    if (/\$|\bCOP\b|\bpesos\b|\d\s*%|\b\d+\s*mil\b|\b\d{1,3}\.\d{3}\b/i.test(textos)) fallos.push('los textos no pueden llevar precios, cifras de dinero ni porcentajes: el precio lo agrega el programa');
    if (/https?:|www\.|@/i.test(textos)) fallos.push('los textos no pueden llevar enlaces ni menciones');
    for (const [k, max] of [['titular', 42], ['apoyo', 95], ['tv_titular', 42], ['tv_apoyo', 80], ['texto', 900]])
        if (!r[k].trim() || [...r[k]].length > max) fallos.push(`${k} debe tener entre 1 y ${max} caracteres`);
    if (r.etiquetas.length > 8 || r.etiquetas.some(e => !/^#[\p{L}\p{N}_]+$/u.test(e))) fallos.push('etiquetas: máximo 8, con # y sin espacios');
    if (!/^https:\/\//.test(r.tendencia_fuente)) fallos.push('tendencia_fuente debe ser una página https');
    return { fallos, articulo };
}

async function preparar({ entrada, salida, otra, prueba, navegador }) {
    const cabeceras = prueba ? null : await conectar(leer(path.join(DATOS, 'conexion-contenido.json'), null));
    const archivoHistorial = path.join(DATOS, 'historial.json');
    const historial = leer(archivoHistorial, []);
    const previas = cabeceras ? await leerPropuestas(cabeceras) : [];
    const cambio = previas.find(p => p.estado === 'cambio' && !previas.some(q => q.reemplaza === p.id));
    if (!cambio && !otra && historial.some(h => h.dia === dia())) return console.log('La propuesta de hoy ya está lista.');

    console.log('Reuniendo fotos y artículos...');
    const [productos, catalogo, servicios, galeria] = await Promise.all(['productos', 'catalogo', 'servicios', 'galeria'].map(leerColeccion));
    // Las promociones no entran: no tienen fecha de fin y podrían estar vencidas
    const articulos = [...productos, ...catalogo, ...servicios].map(a => ({ id: a.id, nombre: (a.nombre || a.titulo || '').trim(), desc: a.desc || '', precio: Number(a.precio) || null, imagen: a.imagen, video: a.tipo_media === 'video' }));
    const turno = new Map(historial.map((h, i) => [h.foto_id, i])); // primero las que llevan más tiempo sin usarse
    const web = [...articulos, ...galeria.map(g => ({ id: g.id, nombre: g.titulo || '', imagen: g.imagen, video: g.tipo_media === 'video' }))]
        .filter(a => a.imagen && !a.video)
        .sort((a, b) => (turno.get(a.id) ?? -1) - (turno.get(b.id) ?? -1) || a.id.split('/')[1].localeCompare(b.id.split('/')[1]));
    const propias = fotosDeCarpeta(entrada);
    const nuevas = propias.filter(f => !turno.has(f.id));
    let elegibles = [...nuevas.slice(0, 5), ...web.slice(0, nuevas.length ? 3 : 8)];
    const misma = cambio && [...propias, ...web].find(c => c.id === cambio.foto_id);
    if (misma) elegibles = [misma, ...elegibles.filter(c => c.id !== misma.id)];

    const trabajo = path.join(DATOS, 'trabajo');
    fs.mkdirSync(trabajo, { recursive: true });
    const candidatas = [], imagenes = [];
    for (const c of elegibles) {
        try {
            const datos = await cargarFoto(c, trabajo), f = path.join(trabajo, `foto-${candidatas.length + 1}.jpg`);
            fs.writeFileSync(f, await navegador.captura(previa(datos), 900, 900, 1, [80]));
            candidatas.push({ ...c, datos });
            imagenes.push(f);
        } catch (e) { console.log(`Aviso: no se pudo usar "${c.nombre}" (${e.message})`); }
    }
    if (!candidatas.length) throw new Error('No hay fotos disponibles.');

    const contexto = {
        hoy: new Date().toLocaleDateString('es-CO', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
        fotos_en_orden: candidatas.map((c, i) => ({ numero: i + 1, foto_id: c.id, nombre: c.nombre, ...(c.tipo === 'video' && { tipo: 'video', segundos: Math.round(c.info.duracion) }) })),
        articulos: articulos.map(({ id, nombre, desc, precio }) => ({ id, nombre, desc: desc.slice(0, 220), tiene_precio: precio >= PRECIO_MINIMO })),
        titulares_ya_usados: (previas.length ? previas.slice(0, 60) : historial.slice(-60)).map(p => p.titular).filter(Boolean),
        ...(cambio && { cambio_pedido: { nota: cambio.nota || '', anterior: { foto_id: cambio.foto_id, titular: cambio.titular, apoyo: cambio.apoyo, texto: cambio.texto } } })
    };
    const base = `${fs.readFileSync(path.join(AQUI, 'instrucciones.md'), 'utf8')}\n\n## Datos de hoy\n\n${JSON.stringify(contexto, null, 1)}`;
    console.log(cambio ? 'ChatGPT está corrigiendo la propuesta con la nota...' : 'ChatGPT está buscando tendencias y escribiendo. Tarda unos minutos...');
    let r = preguntar(trabajo, base, imagenes);
    let { fallos, articulo } = revisar(r, candidatas, articulos);
    if (fallos.length) {
        r = preguntar(trabajo, `${base}\n\n## Corrige tu respuesta anterior\n\n${JSON.stringify(r)}\n\nProblemas: ${fallos.join('; ')}.`, imagenes);
        ({ fallos, articulo } = revisar(r, candidatas, articulos));
        if (fallos.length) throw new Error('La propuesta no pasó la revisión: ' + fallos.join('; '));
    }

    console.log('Montando las piezas...');
    const foto = candidatas.find(c => c.id === r.foto_id);
    const precio = r.mostrar_precio ? `Desde ${pesos(articulo.precio)}` : '';
    const logo = comoDatos(fs.readFileSync(path.join(AQUI, '..', 'logo.png')), 'image/png');
    let tramo;
    if (foto.tipo === 'video') {
        // La TV usa el cuadro del momento elegido como foto; el Reel, unos segundos alrededor de él
        const t = video.momentos(foto.info)[(r.momento || 2) - 1];
        const segundos = Math.min(9, foto.info.duracion);
        tramo = { segundos, inicio: Math.max(0, Math.min(t - 1.5, foto.info.duracion - segundos)) };
        foto.datos = comoDatos(video.cuadro(foto.ruta, foto.info, t, path.join(trabajo, 'cuadro.jpg')), 'image/jpeg');
    }
    // La TV dibuja la pieza en vivo con esta foto; el ancho de 2160 es el de su pantalla
    const medidas = await navegador.medir(foto.datos);
    const ancho = Math.min(2160, medidas.ancho), alto = Math.round(ancho * medidas.alto / medidas.ancho);
    const fotoTv = await navegador.captura(previa(foto.datos), ancho, alto, 1, [92, 86, 80, 70, 60]);
    if (!fotoTv) throw new Error('La foto quedó demasiado pesada.');
    const pieza = { foto: foto.datos, titular: r.titular, apoyo: r.apoyo, precio, color: r.color, efecto: r.efecto };
    let portada, reel;
    if (tramo) {
        const capas = path.join(trabajo, 'capas');
        fs.rmSync(capas, { recursive: true, force: true });
        fs.mkdirSync(capas);
        try {
            await navegador.capas(pieza, capas, { logo, arriba: .07, abajo: .17, segundos: tramo.segundos });
            const destino = path.join(trabajo, 'reel.mp4');
            reel = video.armar(foto.ruta, foto.info, { ...tramo, capas, destino });
            portada = video.portada(destino, tramo.segundos, path.join(trabajo, 'portada.jpg'));
        } finally { fs.rmSync(capas, { recursive: true, force: true }); }
    } else ({ portada, video: reel } = await navegador.grabar(pieza, { logo, arriba: .07, abajo: .17 }));
    const partes = Math.ceil(reel.length / TAMANO_PARTE);
    if (partes > 7) throw new Error('El video quedó demasiado pesado.');

    const texto = [r.texto.trim(), precio && `💰 ${precio}`, '📲 WhatsApp 302 609 3879', r.etiquetas.join(' ')].filter(Boolean).join('\n\n');
    const id = `${dia()}-${Date.now().toString(36)}`;
    const destino = path.join(salida, id);
    fs.mkdirSync(destino);
    fs.writeFileSync(path.join(destino, 'reel.mp4'), reel);
    fs.writeFileSync(path.join(destino, 'portada.jpg'), portada);
    fs.writeFileSync(path.join(destino, 'texto.txt'), `${texto}\n\n---\nIdea: ${r.tendencia}\nFuente: ${r.tendencia_fuente}\n`);
    if (cabeceras) await enviar(cabeceras, id, {
        estado: 'pendiente', dia: dia(), titular: r.titular, apoyo: r.apoyo, texto, foto_id: foto.id, articulo: articulo?.nombre || '',
        tendencia: r.tendencia, tendencia_fuente: r.tendencia_fuente, motivo: r.motivo, reemplaza: cambio?.id || '',
        tv_titular: r.tv_titular, tv_apoyo: r.tv_apoyo, precio, color: r.color, efecto: r.efecto, partes
    }, { foto: fotoTv, ...Object.fromEntries(Array.from({ length: partes }, (_, i) => [`reel-${i}`, reel.subarray(i * TAMANO_PARTE, (i + 1) * TAMANO_PARTE)])) });
    historial.push({ dia: dia(), id, foto_id: foto.id, titular: r.titular });
    guardar(archivoHistorial, historial.slice(-400));
    console.log(`Lista: "${r.titular}". ${cabeceras ? 'Ya está en el panel, en Contenido por aprobar.' : `Guardada en ${destino}. No se envió al panel.`}`);
}

async function principal() {
    const prueba = process.argv.includes('--prueba'); // guarda en la carpeta sin enviar al panel
    const { carpeta } = leer(path.join(DATOS, 'config.json'), {});
    if (!carpeta || !fs.existsSync(carpeta)) throw new Error('No encuentro la carpeta de contenido. Ejecuta Instalar.cmd.');
    const entrada = path.join(carpeta, '1-Fotos nuevas'), salida = path.join(carpeta, '2-Propuestas');
    fs.mkdirSync(entrada, { recursive: true });
    fs.mkdirSync(salida, { recursive: true });

    const candado = path.join(DATOS, 'en-curso');
    if (fs.existsSync(candado) && Date.now() - fs.statSync(candado).mtimeMs < 30 * 60000) throw new Error('Ya se está preparando una propuesta. Espera a que termine.');
    fs.writeFileSync(candado, String(process.pid));
    let navegador;
    try {
        navegador = await abrirNavegador();
        await preparar({ entrada, salida, prueba, navegador, otra: process.argv.includes('--otra') });
    } finally {
        await navegador?.cerrar();
        fs.rmSync(candado, { force: true });
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    principal().catch(e => { console.error('\nNo se pudo preparar la propuesta: ' + e.message); process.exitCode = 1; });
