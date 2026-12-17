// ============================================================
// CONTENIDO-ADMIN.JS — Panel: aprobar el contenido diario
// Las propuestas las crea contenido/generar.mjs. Nada se publica sin pulsar Aprobar.
// Usa db, escapeHTML, crearCuentaLimitada, uploadMedia, enviarAMake y la cuenta de Cloudinary de admin.js
// ============================================================
(() => {
    const el = (id) => document.getElementById(id);
    const ahora = () => firebase.firestore.FieldValue.serverTimestamp();
    const coleccion = () => db.collection('contenido_propuestas');
    const PIEZAS_EN_TV = 5; // las piezas diarias más viejas salen de la pantalla
    const ESTADOS = {
        publicando: 'Publicando...', publicada: 'Publicada', cambio: 'Esperando la corrección',
        descartada: 'Descartada', revisar: 'Revisar antes de repetir'
    };

    let propuestas = [];
    const listos = new Map(); // videos ya publicados, bajados de Cloudinary para TikTok
    let imagenes = new Map();
    let detener = null;

    async function leerImagen(id, pieza) {
        const clave = `${id}/${pieza}`;
        if (!imagenes.has(clave)) {
            const d = await coleccion().doc(id).collection('archivos').doc(pieza).get();
            if (!d.exists) throw new Error('la imagen no llegó completa');
            return guardar(clave, new Blob([d.data().jpg.toUint8Array()], { type: 'image/jpeg' }));
        }
        return imagenes.get(clave);
    }

    function guardar(clave, blob) {
        imagenes.set(clave, { blob, url: URL.createObjectURL(blob) });
        return imagenes.get(clave);
    }

    // El video llega en partes porque Firestore admite 1 MiB por documento
    async function leerVideo(p) {
        const clave = `${p.id}/reel`;
        if (imagenes.has(clave)) return imagenes.get(clave);
        const partes = await Promise.all(Array.from({ length: Number(p.partes) }, (_, i) => coleccion().doc(p.id).collection('archivos').doc(`reel-${i}`).get()));
        if (!partes.length || partes.some(d => !d.exists)) throw new Error('el video no llegó completo');
        return guardar(clave, new Blob(partes.map(d => d.data().jpg.toUint8Array()), { type: 'video/mp4' }));
    }

    const datosTV = (p) => ({ titular: p.tv_titular, apoyo: p.tv_apoyo, precio: p.precio, color: p.color, efecto: p.efecto });

    // Ya atendida, sus archivos sobran: lo publicado vive en Cloudinary e ImgBB
    async function borrarArchivos(id) {
        const lote = db.batch();
        (await coleccion().doc(id).collection('archivos').get()).forEach(d => lote.delete(d.ref));
        await lote.commit();
    }
    const limpiar = (id) => borrarArchivos(id).catch(e => console.warn('Archivos sin borrar:', e));

    const fuente = (p) => /^https:\/\//.test(p.tendencia_fuente || '')
        ? `<a href="${escapeHTML(p.tendencia_fuente)}" target="_blank" rel="noopener noreferrer" class="underline text-cyan-400">Ver fuente</a>` : '';

    function tarjeta(p) {
        const casilla = (nombre, texto) => `<label class="flex items-center gap-3 py-2 text-white cursor-pointer"><input type="checkbox" data-campo="${nombre}" checked class="w-5 h-5 accent-pink-500"> ${texto}</label>`;
        const div = document.createElement('article');
        div.className = 'bg-gray-900 border border-gray-800 rounded-xl p-4 md:p-6 grid lg:grid-cols-2 gap-6';
        div.dataset.id = p.id;
        div.innerHTML = `
            <div class="flex flex-col gap-4">
                <div><p class="text-sm text-gray-400 mb-2">Reel de Instagram y Facebook</p><video data-pieza="reel" controls autoplay muted loop playsinline aria-label="Reel: ${escapeHTML(p.titular)}" class="w-full max-w-xs rounded-lg bg-gray-800" style="aspect-ratio:9/16"></video></div>
                <div><p class="text-sm text-gray-400 mb-2">Pantalla TV</p><div data-pieza="tv" role="img" aria-label="Pieza para la TV: ${escapeHTML(p.tv_titular)}" class="relative w-full max-w-xs rounded-lg bg-gray-800 overflow-hidden" style="aspect-ratio:9/16"></div>
                    <button data-accion="repetir" class="mt-2 px-4 py-3 bg-gray-800 hover:bg-gray-700 text-white font-semibold rounded-lg">Repetir animación</button></div>
            </div>
            <div class="flex flex-col gap-4">
                <label class="text-sm text-gray-400">Texto de la publicación (puedes corregirlo)
                    <textarea data-campo="texto" rows="13" maxlength="2000" class="mt-2 w-full bg-gray-950 border border-gray-700 rounded-lg p-3 text-base text-white">${escapeHTML(p.texto)}</textarea></label>
                <div>${casilla('redes', 'Publicar en Instagram y Facebook')}${casilla('tv', 'Mostrar en la pantalla TV')}</div>
                <details class="text-sm text-gray-300"><summary class="cursor-pointer py-2">Por qué esta idea</summary>
                    <p class="mb-2">${escapeHTML(p.tendencia)}</p><p class="mb-2">${escapeHTML(p.motivo)}</p>${fuente(p)}</details>
                <p data-aviso class="text-sm text-red-400 hidden" role="alert"></p>
                <button data-accion="aprobar" class="w-full py-3 bg-pink-600 hover:bg-pink-500 text-white font-bold rounded-lg">Aprobar y publicar</button>
                <button data-accion="tiktok" class="w-full py-3 bg-gray-800 hover:bg-gray-700 text-white font-semibold rounded-lg">Llevar el video a TikTok</button>
                <div class="grid grid-cols-2 gap-3">
                    <button data-accion="cambiar" class="py-3 bg-gray-800 hover:bg-gray-700 text-white font-semibold rounded-lg">Pedir un cambio</button>
                    <button data-accion="descartar" class="py-3 bg-gray-800 hover:bg-gray-700 text-white font-semibold rounded-lg">Descartar</button>
                </div>
            </div>`;
        const falla = (e) => avisar(div, `No se pudo mostrar una pieza: ${e.message}. No la apruebes.`);
        leerVideo(p).then(v => { div.querySelector('[data-pieza="reel"]').src = v.url; }).catch(falla);
        leerImagen(p.id, 'foto').then(() => animar(div, p)).catch(falla);
        return div;
    }

    async function animar(div, p) {
        const { url } = await leerImagen(p.id, 'foto');
        const caja = div.querySelector('[data-pieza="tv"]');
        if (caja.clientWidth) await PiezaAnimada.montar(caja, { ...datosTV(p), foto: url }, { arriba: .05, abajo: .1, rodante: false });
    }

    function avisar(div, texto) {
        const a = div.querySelector('[data-aviso]');
        a.innerText = texto;
        a.classList.remove('hidden');
    }

    // Conserva las tarjetas ya abiertas: si llega otra propuesta no se pierde lo que se está escribiendo
    function pintar() {
        const lista = el('contenido-list');
        const pendientes = propuestas.filter(p => p.estado === 'pendiente');
        const abiertas = new Map([...lista.querySelectorAll('article')].map(a => [a.dataset.id, a]));
        lista.replaceChildren(...pendientes.map(p => abiertas.get(p.id) || tarjeta(p)));
        if (!pendientes.length) lista.innerHTML = '<p class="text-center text-gray-400 py-10">No hay contenido por aprobar.</p>';
        el('contenido-cuenta').innerText = pendientes.length || '';
        el('contenido-cuenta').classList.toggle('hidden', !pendientes.length);
        el('contenido-historial').innerHTML = propuestas.filter(p => p.estado !== 'pendiente').slice(0, 20).map(p => `
            <li class="py-3 flex justify-between gap-4"><span class="text-white">${escapeHTML(p.titular)}<span class="block text-xs text-gray-400">${escapeHTML(p.dia)}${p.resultado ? ' · ' + escapeHTML(p.resultado) : ''}</span></span>
            <span class="flex flex-col items-end gap-2"><span class="text-sm whitespace-nowrap ${p.estado === 'revisar' ? 'text-yellow-400' : 'text-gray-400'}">${ESTADOS[p.estado] || ''}</span>
            ${p.video_url ? `<button data-tiktok="${escapeHTML(p.id)}" class="px-3 py-2 bg-gray-800 hover:bg-gray-700 text-white text-sm font-semibold rounded-lg">${listos.has(p.id) ? 'Compartir en TikTok' : 'Preparar para TikTok'}</button>` : ''}</span></li>`).join('')
            || '<li class="py-3 text-gray-400">Todavía no hay historial.</li>';
    }

    // Solo avanza quien la encuentre pendiente: evita publicar dos veces desde dos equipos
    function tomar(id, cambios) {
        const ref = coleccion().doc(id);
        return db.runTransaction(async t => {
            const d = await t.get(ref);
            if (!d.exists || d.data().estado !== 'pendiente') throw new Error('Esta propuesta ya se atendió en otro equipo.');
            t.update(ref, { ...cambios, atendida_en: ahora() });
        });
    }

    async function subir(id, pieza) {
        const { blob } = await leerImagen(id, pieza);
        // Cloudinary guarda el original sin recomprimirlo; ya recibe los videos
        const datos = new FormData();
        datos.append('file', blob, `${id}-${pieza}.jpg`);
        datos.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
        const r = await (await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, { method: 'POST', body: datos })).json().catch(() => ({}));
        if (!r.secure_url) throw new Error('no se pudo subir la foto de la TV' + (r.error?.message ? ': ' + r.error.message : ''));
        return r.secure_url;
    }

    async function ponerEnTV(url, pieza) {
        await db.collection('tv_cartelera').add({ url, tipo: 'animada', pieza, duracion: 12, origen: 'contenido_diario', timestamp: ahora() });
        const todas = (await db.collection('tv_cartelera').where('origen', '==', 'contenido_diario').get()).docs
            .sort((a, b) => (b.data().timestamp?.toMillis() ?? Infinity) - (a.data().timestamp?.toMillis() ?? Infinity));
        await Promise.all(todas.slice(PIEZAS_EN_TV).map(d => d.ref.delete()));
        if (window.cargarTV) window.cargarTV();
    }

    // TikTok no admite publicar desde aquí: en el celular abre el menú de compartir (TikTok o Guardar video);
    // en el computador descarga el archivo. El texto queda copiado para pegarlo como descripción.
    // Todo ocurre en el mismo toque: el iPhone no deja compartir si antes se espera una descarga.
    function llevarATikTok(blob, p, texto) {
        const archivo = new File([blob], `impression-${p.dia || 'reel'}.mp4`, { type: 'video/mp4' });
        const copiado = navigator.clipboard?.writeText(texto).then(() => true, () => false) ?? Promise.resolve(false);
        const celular = matchMedia('(pointer: coarse)').matches;
        if (celular && navigator.canShare?.({ files: [archivo] })) {
            return navigator.share({ files: [archivo] }).then(() => copiado, e => { if (e.name !== 'AbortError') throw e; return copiado; });
        }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(archivo);
        a.download = archivo.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        return copiado;
    }
    const avisoTikTok = (copiado) => alert(copiado
        ? 'El texto quedó copiado. En TikTok sube el video y pega el texto en la descripción. Agrega ahí una canción en tendencia.'
        : 'En TikTok sube el video y copia el texto de la publicación en la descripción. Agrega ahí una canción en tendencia.');

    async function aprobar(div, p) {
        const campo = (n) => div.querySelector(`[data-campo="${n}"]`);
        const texto = campo('texto').value.trim(), redes = campo('redes').checked, tv = campo('tv').checked;
        if (!redes && !tv) throw new Error('Marca al menos un lugar para publicar.');
        if (!texto) throw new Error('El texto está vacío.');
        const lugares = [redes && 'Instagram y Facebook', tv && 'la pantalla TV'].filter(Boolean).join(' y en ');
        if (!confirm(`Se publicará ahora en ${lugares}. ¿Continuar?`)) return;
        // Las imágenes se suben antes de tomarla: si algo falla aquí, sigue pendiente y se puede repetir
        const urlRed = redes && (await uploadMedia(new File([(await leerVideo(p)).blob], `${p.id}.mp4`, { type: 'video/mp4' }))).url;
        const urlTv = tv && await subir(p.id, 'foto');
        await tomar(p.id, { estado: 'publicando', texto });
        const hechos = [], fallos = [];
        if (redes) {
            try {
                await enviarAMake('contenido_diario', { nombre: p.titular, titulo: texto, imagen: urlRed, tipo_media: 'video', formato_redes: 'reel' });
                hechos.push('enviada a redes');
            } catch (e) { console.error('Contenido a Make:', e); fallos.push('no se confirmó el envío a redes: mira Instagram y Facebook'); }
        }
        if (tv) {
            try { await ponerEnTV(urlTv, datosTV(p)); hechos.push('en la TV'); }
            catch (e) { console.error('Contenido a TV:', e); fallos.push('revisa la pestaña Pantalla TV'); }
        }
        // El enlace del video queda para llevarlo después a TikTok
        await coleccion().doc(p.id).update({ estado: fallos.length ? 'revisar' : 'publicada', resultado: [...hechos, ...fallos].join(' · '), ...(urlRed && { video_url: urlRed }) });
        if (!fallos.length) limpiar(p.id);
    }

    el('contenido-list').addEventListener('click', async (e) => {
        const boton = e.target.closest('[data-accion]');
        if (!boton) return;
        const div = boton.closest('article');
        const p = propuestas.find(x => x.id === div.dataset.id);
        const botones = div.querySelectorAll('button');
        if (boton.dataset.accion === 'repetir') return animar(div, p).catch(e => avisar(div, e.message));
        if (boton.dataset.accion === 'tiktok') {
            const video = imagenes.get(`${p.id}/reel`);
            if (!video) return avisar(div, 'El video aún no termina de cargar. Espera unos segundos.');
            return llevarATikTok(video.blob, p, div.querySelector('[data-campo="texto"]').value.trim()).then(avisoTikTok).catch(e => avisar(div, 'No se pudo preparar el video: ' + e.message));
        }
        const texto = boton.innerText;
        botones.forEach(b => { b.disabled = true; });
        div.querySelector('[data-aviso]').classList.add('hidden');
        try {
            if (boton.dataset.accion === 'aprobar') { boton.innerText = 'Publicando...'; await aprobar(div, p); }
            if (boton.dataset.accion === 'cambiar') {
                const nota = prompt('¿Qué quieres cambiar? Por ejemplo: usa otra foto, o un tono más formal.');
                if (nota?.trim()) { await tomar(p.id, { estado: 'cambio', nota: nota.trim().slice(0, 500) }); limpiar(p.id); }
            }
            if (boton.dataset.accion === 'descartar' && confirm('¿Descartar esta propuesta? No se publicará.')) { await tomar(p.id, { estado: 'descartada' }); limpiar(p.id); }
        } catch (error) {
            console.error('Error en contenido:', error);
            avisar(div, error.message);
        } finally {
            botones.forEach(b => { b.disabled = false; });
            boton.innerText = texto;
        }
    });

    // Publicados: primero se baja el video de Cloudinary y luego, con otro toque, se comparte
    el('contenido-historial').addEventListener('click', async (e) => {
        const boton = e.target.closest('[data-tiktok]');
        if (!boton) return;
        const p = propuestas.find(x => x.id === boton.dataset.tiktok);
        if (!p) return;
        if (listos.has(p.id)) return llevarATikTok(listos.get(p.id), p, p.texto || '').then(avisoTikTok).catch(e => alert('No se pudo preparar el video: ' + e.message));
        boton.disabled = true;
        boton.innerText = 'Preparando...';
        try {
            const r = await fetch(p.video_url);
            if (!r.ok) throw new Error('Cloudinary respondió ' + r.status);
            listos.set(p.id, await r.blob());
            boton.innerText = 'Compartir en TikTok';
        } catch (error) {
            console.error('Video para TikTok:', error);
            boton.innerText = 'Preparar para TikTok';
            alert('No se pudo bajar el video: ' + error.message);
        } finally { boton.disabled = false; }
    });

    // El computador que prepara el contenido usa una cuenta propia que solo puede crear propuestas
    el('contenido-conectar').addEventListener('click', async () => {
        if (!confirm('Se descargará un archivo para conectar el computador que prepara el contenido. El computador conectado antes dejará de funcionar. ¿Continuar?')) return;
        const boton = el('contenido-conectar');
        boton.disabled = true;
        try {
            const clave = [...crypto.getRandomValues(new Uint8Array(24))].map(n => n.toString(16).padStart(2, '0')).join('');
            const { uid, correo } = await crearCuentaLimitada('contenido', clave, 'Generador de contenido');
            const lote = db.batch();
            (await db.collection('contenido_equipos').get()).forEach(d => lote.delete(d.ref));
            lote.set(db.collection('contenido_equipos').doc(uid), { creado_en: ahora() });
            await lote.commit();
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([JSON.stringify({ correo, clave })], { type: 'application/json' }));
            a.download = 'conexion-contenido.json';
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        } catch (error) {
            console.error('Error conectando el generador:', error);
            alert('No se pudo crear la conexión: ' + error.message);
        } finally { boton.disabled = false; }
    });

    // La vista previa necesita su tamaño real: se anima al abrir la pestaña
    document.querySelector('[data-tab="tab-contenido"]').addEventListener('click', () => requestAnimationFrame(() => {
        el('contenido-list').querySelectorAll('article').forEach(div => {
            const p = propuestas.find(x => x.id === div.dataset.id);
            if (p) animar(div, p).catch(e => avisar(div, e.message));
        });
    }));

    window.detenerContenido = () => {
        if (detener) detener();
        detener = null;
        imagenes.forEach(i => URL.revokeObjectURL(i.url));
        imagenes = new Map();
        propuestas = [];
        el('contenido-list').replaceChildren();
    };

    window.iniciarContenido = () => {
        window.detenerContenido();
        detener = coleccion().orderBy('creada_en', 'desc').limit(40).onSnapshot(s => {
            propuestas = s.docs.map(d => ({ ...d.data(), id: d.id }));
            pintar();
        }, error => {
            console.error('Error al cargar contenido:', error);
            el('contenido-list').innerHTML = '<p class="text-center text-red-400 py-10">No se pudo cargar el contenido.</p>';
        });
    };
})();
