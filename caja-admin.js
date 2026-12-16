// ============================================================
// CAJA-ADMIN.JS — Panel: artículos de caja, ventas y cierres
// Usa db, escapeHTML y los modales de admin.js / admin.html
// ============================================================
(() => {
    const el = (id) => document.getElementById(id);
    const pesos = (n) => (n < 0 ? '-$' : '$') + Math.abs(Number(n) || 0).toLocaleString('es-CO');
    const normal = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const ahora = () => firebase.firestore.FieldValue.serverTimestamp();
    const TIPOS = { producto: 'Producto', servicio: 'Servicio', nevera: 'Nevera' };
    const COLOR = { producto: 'text-cyan-400', servicio: 'text-pink-400', nevera: 'text-yellow-400' };

    let articulos = [];
    let ventas = [];
    let movimientos = [];
    let turnos = [];
    let escuchas = [];
    let escuchasPeriodo = [];

    // ================= ARTÍCULOS DE CAJA =================
    function pintarArticulos() {
        const term = normal(el('art-buscar').value);
        const filtro = el('art-filtro').value;
        const pocos = (a) => a.stock !== null && a.stock <= (a.stock_minimo || 0);
        const lista = articulos.filter(a => (!term || normal(a.nombre).includes(term) || normal(a.codigo) === term)
            && (!filtro || (filtro === 'pocos' ? pocos(a) : filtro === 'ocultos' ? a.activo === false : a.tipo === filtro)));
        const bajos = articulos.filter(a => a.activo !== false && pocos(a)).length;
        el('art-resumen').innerText = `${articulos.length} artículo(s)` + (bajos ? ` · ${bajos} por reponer` : '');
        if (!lista.length) {
            el('articulos-list').innerHTML = `<tr><td colspan="5" class="text-center py-10 text-gray-400">${articulos.length
                ? 'Ningún artículo coincide.' : 'Todavía no hay artículos. Usa “Agregar artículo” o “Cargar varios” para empezar.'}</td></tr>`;
            return;
        }
        el('articulos-list').innerHTML = lista.map(a => `
            <tr data-id="${escapeHTML(a.id)}" class="hover:bg-gray-800 ${a.activo === false ? 'opacity-50' : ''}">
                <td class="px-4 py-3"><span class="font-semibold text-white">${a.favorito ? '★ ' : ''}${escapeHTML(a.nombre)}</span>
                    ${a.codigo ? `<span class="block text-xs text-gray-400">Código ${escapeHTML(a.codigo)}</span>` : ''}</td>
                <td class="px-4 py-3 ${COLOR[a.tipo] || ''}">${TIPOS[a.tipo] || ''}</td>
                <td class="px-4 py-3 text-white font-semibold whitespace-nowrap">${a.precio_libre
                    ? (a.precio ? `Desde ${pesos(a.precio)}` : 'Se escribe al vender') : pesos(a.precio)}${a.unidad ? `<span class="text-xs text-gray-400"> / ${escapeHTML(a.unidad)}</span>` : ''}</td>
                <td class="px-4 py-3 whitespace-nowrap ${pocos(a) ? 'text-red-400 font-bold' : ''}">${a.stock === null ? 'Sin control' : Number(a.stock).toLocaleString('es-CO')}
                    ${a.stock === null ? '' : '<button data-accion="recibir" class="ml-2 px-3 py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-lg text-xs">+ Recibir</button>'}</td>
                <td class="px-4 py-3 whitespace-nowrap text-right">
                    <button data-accion="editar" class="px-3 py-2 bg-blue-900 hover:bg-blue-800 text-blue-200 rounded-lg text-xs">Editar</button>
                    <button data-accion="ocultar" class="px-3 py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-lg text-xs">${a.activo === false ? 'Mostrar' : 'Ocultar'}</button>
                    <button data-accion="eliminar" class="px-3 py-2 bg-red-900 hover:bg-red-800 text-red-200 rounded-lg text-xs">Eliminar</button>
                </td>
            </tr>`).join('');
    }

    const coleccion = () => db.collection('pos_articulos');
    const repetido = (nombre, id) => articulos.some(a => a.id !== id && normal(a.nombre) === normal(nombre));

    el('articulos-list').addEventListener('click', async e => {
        const boton = e.target.closest('[data-accion]');
        if (!boton) return;
        const a = articulos.find(x => x.id === boton.closest('tr').dataset.id);
        if (!a) return;
        try {
            if (boton.dataset.accion === 'editar') editarArticulo(a);
            if (boton.dataset.accion === 'ocultar') await coleccion().doc(a.id).update({ activo: a.activo === false });
            if (boton.dataset.accion === 'recibir') {
                const texto = prompt(`¿Cuántas unidades de "${a.nombre}" llegaron?\nPara descontar, escribe un número negativo.`);
                if (texto === null) return;
                const n = Number(texto.replace(',', '.'));
                if (!n) return alert("Escribe un número.");
                await coleccion().doc(a.id).update({ stock: firebase.firestore.FieldValue.increment(n) });
            }
            if (boton.dataset.accion === 'eliminar' && confirm(`¿Eliminar "${a.nombre}" de la caja? Las ventas ya hechas se conservan.`)) {
                await coleccion().doc(a.id).delete();
            }
        } catch (error) {
            console.error("Error en artículo:", error);
            alert("No se pudo guardar el cambio: " + error.message);
        }
    });

    function sincronizarFormulario() {
        el('articulo-stock-campos').classList.toggle('hidden', !el('articulo-controla').checked);
        el('articulo-precio').required = !el('articulo-libre').checked;
    }

    window.nuevoArticulo = () => {
        window.openModal('articulo');
        sincronizarFormulario();
        el('articulo-nombre').focus();
    };

    function editarArticulo(a) {
        window.openModal('articulo', true);
        el('articulo-id').value = a.id;
        el('articulo-nombre').value = a.nombre;
        el('articulo-tipo').value = a.tipo;
        el('articulo-precio').value = a.precio || '';
        el('articulo-libre').checked = !!a.precio_libre;
        el('articulo-unidad').value = a.unidad || '';
        el('articulo-codigo').value = a.codigo || '';
        el('articulo-favorito').checked = !!a.favorito;
        el('articulo-controla').checked = a.stock !== null;
        el('articulo-stock').value = el('articulo-stock').dataset.antes = a.stock ?? '';
        el('articulo-minimo').value = a.stock_minimo || '';
        sincronizarFormulario();
    }

    el('articulo-controla').addEventListener('change', sincronizarFormulario);
    el('articulo-libre').addEventListener('change', sincronizarFormulario);
    // Los productos y la nevera normalmente llevan existencias; los servicios no
    el('articulo-tipo').addEventListener('change', () => {
        if (el('articulo-id').value) return;
        el('articulo-controla').checked = el('articulo-tipo').value !== 'servicio';
        sincronizarFormulario();
    });

    el('form-articulo').addEventListener('submit', async e => {
        e.preventDefault();
        const id = el('articulo-id').value;
        const btn = el('btn-save-articulo');
        const controla = el('articulo-controla').checked;
        const stock = el('articulo-stock');
        const datos = {
            nombre: el('articulo-nombre').value.trim(),
            tipo: el('articulo-tipo').value,
            precio: Math.round(Number(el('articulo-precio').value)) || 0,
            precio_libre: el('articulo-libre').checked,
            unidad: el('articulo-unidad').value.trim(),
            codigo: el('articulo-codigo').value.trim(),
            favorito: el('articulo-favorito').checked,
            stock_minimo: controla ? Number(el('articulo-minimo').value) || 0 : 0,
            actualizado: ahora()
        };
        if (!datos.nombre) return alert("Escribe el nombre.");
        if (!datos.precio_libre && !(datos.precio > 0)) return alert("Escribe el precio o marca “El precio cambia en cada venta”.");
        if (repetido(datos.nombre, id)) return alert("Ya hay un artículo con ese nombre.");
        if (datos.codigo && articulos.some(a => a.id !== id && normal(a.codigo) === normal(datos.codigo))) return alert("Ese código ya lo tiene otro artículo.");
        // Al editar, no reescribir existencias que no se tocaron: la caja pudo vender mientras tanto
        if (!controla) datos.stock = null;
        else if (!id || stock.value !== stock.dataset.antes) datos.stock = Number(stock.value) || 0;

        btn.disabled = true;
        try {
            if (id) await coleccion().doc(id).update(datos);
            else await coleccion().add({ ...datos, activo: true, origen: null });
            window.closeModal('articulo');
        } catch (error) {
            console.error("Error guardando artículo:", error);
            alert("No se pudo guardar: " + error.message);
        } finally { btn.disabled = false; }
    });

    // --- Cargar varios ---
    // Servicios habituales sin precio: se completan en el cuadro antes de guardar
    const EJEMPLO = ['Fotocopia blanco y negro', 'Fotocopia a color', 'Impresión blanco y negro', 'Impresión a color', 'Escaneo',
        'Plastificado', 'Anillado', 'Fotos para documento', 'Impresión fotográfica', 'Impresión de plano', 'Transcripción de texto',
        'Hoja de vida', 'Diseño gráfico', 'Trámite en línea'].map(n => `${n} ;  ; servicio`).join('\n');

    function leerPrecio(texto) {
        return Number(String(texto || '').trim().replace(/[.,]\d{1,2}$/, '').replace(/\D/g, '')) || 0;
    }

    function leerLote() {
        const vistos = new Set(articulos.map(a => normal(a.nombre)));
        const codigos = new Set(articulos.map(a => normal(a.codigo)).filter(Boolean));
        const nuevos = [], omitidos = [];
        el('lote-texto').value.split(/\r?\n/).forEach((linea, i) => {
            const [nombre, precio, tipo, stock, codigo] = linea.split(/[\t;]/).map(c => c.trim());
            if (!nombre || (i === 0 && normal(nombre) === 'nombre')) return;
            if (vistos.has(normal(nombre))) return omitidos.push(nombre);
            vistos.add(normal(nombre));
            const t = Object.keys(TIPOS).find(k => normal(tipo).startsWith(k.slice(0, 5))) || el('lote-tipo').value;
            const valor = leerPrecio(precio);
            const cantidad = stock ? Number(stock.replace(',', '.')) : NaN;
            const repite = codigo && codigos.has(normal(codigo));
            if (codigo) codigos.add(normal(codigo));
            nuevos.push({
                nombre, tipo: t, precio: valor, precio_libre: !valor, unidad: '', codigo: repite ? '' : codigo || '', favorito: false,
                stock: Number.isFinite(cantidad) ? cantidad : null, stock_minimo: 0, activo: true, origen: null
            });
        });
        return { nuevos, omitidos };
    }

    function pintarLote() {
        const { nuevos, omitidos } = leerLote();
        el('btn-save-articulos-lote').disabled = !nuevos.length;
        el('lote-resumen').innerText = nuevos.length
            ? `Se agregarán ${nuevos.length}: ` + nuevos.slice(0, 4).map(a => `${a.nombre} (${TIPOS[a.tipo]}, ${a.precio ? pesos(a.precio) : 'precio al vender'})`).join(', ') + (nuevos.length > 4 ? '...' : '')
            : 'Aún no hay artículos nuevos en el cuadro.';
        if (omitidos.length) el('lote-resumen').innerText += ` Ya existen y se omiten: ${omitidos.slice(0, 5).join(', ')}${omitidos.length > 5 ? '...' : ''}.`;
    }

    async function guardarVarios(lista) {
        for (let i = 0; i < lista.length; i += 400) {
            const batch = db.batch();
            lista.slice(i, i + 400).forEach(a => batch.set(coleccion().doc(), { ...a, actualizado: ahora() }));
            await batch.commit();
        }
    }

    window.cargarVarios = () => { window.openModal('articulos-lote'); pintarLote(); el('lote-texto').focus(); };
    el('lote-texto').addEventListener('input', pintarLote);
    el('lote-tipo').addEventListener('change', pintarLote);
    el('lote-ejemplo').addEventListener('click', () => {
        const t = el('lote-texto');
        t.value = (t.value.trim() ? t.value.trim() + '\n' : '') + EJEMPLO;
        pintarLote();
    });
    el('form-articulos-lote').addEventListener('submit', async e => {
        e.preventDefault();
        const btn = el('btn-save-articulos-lote');
        const { nuevos } = leerLote();
        btn.disabled = true;
        try {
            await guardarVarios(nuevos);
            window.closeModal('articulos-lote');
        } catch (error) {
            console.error("Error en carga:", error);
            alert("No se pudieron guardar todos: " + error.message);
        } finally { btn.disabled = false; }
    });

    el('art-buscar').addEventListener('input', pintarArticulos);
    el('art-filtro').addEventListener('change', pintarArticulos);

    // ================= VENTAS Y CIERRES =================
    const fechaVenta = (v) => (v.fecha_equipo || v.timestamp)?.toDate?.() || new Date();
    const hoy = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
    // Las ventas antiguas no tienen el detalle de pagos
    const pagosDe = (v) => v.pagos || { [v.metodo_pago || 'Sin registrar']: Number(v.total) || 0 };

    function escucharPeriodo() {
        escuchasPeriodo.forEach(p => p());
        const desde = new Date(el('ven-desde').value + 'T00:00:00');
        const hasta = new Date(el('ven-hasta').value + 'T23:59:59.999');
        if (isNaN(desde) || isNaN(hasta)) return;
        const error = (donde) => (e) => {
            console.error("Error al cargar:", e);
            el(donde).innerHTML = '<tr><td colspan="6" class="text-center py-10 text-red-400">No se pudieron cargar los datos.</td></tr>';
        };
        const consulta = (col) => db.collection(col).where('timestamp', '>=', desde).where('timestamp', '<=', hasta).orderBy('timestamp', 'desc');
        escuchasPeriodo = [
            consulta('ventas').onSnapshot(s => { ventas = s.docs.map(d => ({ id: d.id, ...d.data() })); pintarVentas(); }, error('ventas-list')),
            consulta('caja_movimientos').onSnapshot(s => { movimientos = s.docs.map(d => d.data()); pintarVentas(); }, error('movimientos-list'))
        ];
    }

    function pintarVentas() {
        const validas = ventas.filter(v => !v.anulada);
        const medios = {};
        validas.forEach(v => Object.entries(pagosDe(v)).forEach(([m, n]) => { medios[m] = (medios[m] || 0) + n; }));
        const suma = (t) => movimientos.filter(m => m.tipo === t).reduce((s, m) => s + m.monto, 0);
        const tarjeta = (titulo, valor, clase = 'text-white') => `<div class="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <p class="text-xs text-gray-400">${escapeHTML(titulo)}</p><p class="text-xl font-bold ${clase}">${pesos(valor)}</p></div>`;
        el('ventas-totales').innerHTML = tarjeta(`Vendido (${validas.length} ventas)`, validas.reduce((s, v) => s + (Number(v.total) || 0), 0), 'text-green-400')
            + Object.entries(medios).map(([m, n]) => tarjeta(m, n)).join('')
            + (suma('entrada') ? tarjeta('Entradas de dinero', suma('entrada')) : '') + (suma('salida') ? tarjeta('Salidas de dinero', -suma('salida'), 'text-red-400') : '');

        el('ventas-list').innerHTML = ventas.length ? ventas.map(v => `
            <tr data-id="${escapeHTML(v.id)}" class="hover:bg-gray-800 ${v.anulada ? 'opacity-60' : ''}">
                <td class="px-4 py-3 whitespace-nowrap text-white">${fechaVenta(v).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })}<span class="block text-xs text-gray-400">${escapeHTML(v.id.slice(0, 6).toUpperCase())}</span></td>
                <td class="px-4 py-3 whitespace-nowrap">${escapeHTML(v.vendedor_nombre)}</td>
                <td class="px-4 py-3 text-xs">${(v.articulos || []).map(a => `${escapeHTML(Number(a.cantidad).toLocaleString('es-CO'))} x ${escapeHTML(a.nombre)} (${pesos(a.subtotal ?? a.precio * a.cantidad)})`).join('<br>')}
                    ${v.nota ? `<span class="block text-gray-300 mt-1">Nota: ${escapeHTML(v.nota)}</span>` : ''}</td>
                <td class="px-4 py-3 whitespace-nowrap">${Object.entries(pagosDe(v)).map(([m, n]) => v.metodo_pago === 'Mixto' ? `${escapeHTML(m)} ${pesos(n)}` : escapeHTML(m)).join('<br>')}</td>
                <td class="px-4 py-3 whitespace-nowrap font-bold ${v.anulada ? 'line-through' : 'text-green-400'}">${pesos(v.total)}</td>
                <td class="px-4 py-3 text-right">${v.anulada ? `<span class="text-red-400 text-xs">Anulada: ${escapeHTML(v.motivo_anulacion)}</span>`
                    : '<button data-anular class="px-3 py-2 bg-red-900 hover:bg-red-800 text-red-200 rounded-lg text-xs">Anular</button>'}</td>
            </tr>`).join('') : '<tr><td colspan="6" class="text-center py-10 text-gray-400">No hay ventas en estas fechas.</td></tr>';

        el('movimientos-list').innerHTML = movimientos.length ? movimientos.map(m => `<tr>
                <td class="px-4 py-3 whitespace-nowrap text-white">${m.timestamp?.toDate().toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) || 'Reciente'}</td>
                <td class="px-4 py-3">${escapeHTML(m.vendedor_nombre)}</td><td class="px-4 py-3">${escapeHTML(m.motivo)}</td>
                <td class="px-4 py-3 font-bold whitespace-nowrap ${m.tipo === 'salida' ? 'text-red-400' : 'text-green-400'}">${pesos(m.tipo === 'salida' ? -m.monto : m.monto)}</td></tr>`).join('')
            : '<tr><td colspan="4" class="text-center py-6 text-gray-400">Sin entradas ni salidas en estas fechas.</td></tr>';
    }

    el('ventas-list').addEventListener('click', async e => {
        const boton = e.target.closest('[data-anular]');
        if (!boton) return;
        const v = ventas.find(x => x.id === boton.closest('tr').dataset.id);
        const motivo = prompt(`Anular la venta de ${pesos(v.total)} (${v.vendedor_nombre}).\nLas existencias vuelven al inventario. Esto no se puede deshacer.\n\n¿Por qué se anula?`);
        if (motivo === null) return;
        if (!motivo.trim()) return alert("Escribe el motivo para anular.");
        boton.disabled = true;
        try {
            await db.runTransaction(async tx => {
                const ref = db.collection('ventas').doc(v.id);
                const venta = (await tx.get(ref)).data();
                if (venta.anulada) throw new Error("La venta ya estaba anulada.");
                const devolver = new Map();
                (venta.articulos || []).filter(a => a.controla_stock).forEach(a => {
                    const ruta = `${a.coleccion}/${a.id}`;
                    devolver.set(ruta, (devolver.get(ruta) || 0) + a.cantidad);
                });
                const docs = [];
                for (const [ruta, n] of devolver) docs.push([await tx.get(db.doc(ruta)), n]);
                tx.update(ref, { anulada: true, motivo_anulacion: motivo.trim(), anulada_en: ahora() });
                // Un artículo eliminado o que ya no controla existencias no se devuelve
                docs.forEach(([d, n]) => { if (d.exists && typeof d.data().stock === 'number') tx.update(d.ref, { stock: Math.round((d.data().stock + n) * 100) / 100 }); });
            });
        } catch (error) {
            console.error("Error al anular:", error);
            alert("No se pudo anular: " + error.message);
            boton.disabled = false;
        }
    });

    function pintarTurnos() {
        const f = (t) => t?.toDate?.().toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) || '';
        el('turnos-list').innerHTML = turnos.length ? turnos.map(t => {
            const abierto = t.estado === 'abierto';
            const dif = t.diferencia || 0;
            return `<tr><td class="px-4 py-3 whitespace-nowrap text-white">${f(t.abierto_en)}<span class="block text-xs text-gray-400">${escapeHTML(t.abierto_por)}</span></td>
                <td class="px-4 py-3 whitespace-nowrap">${abierto ? '<span class="text-green-400 font-bold">Abierta ahora</span>' : `${f(t.cerrado_en)}<span class="block text-xs text-gray-400">${escapeHTML(t.cerrado_por)}</span>`}</td>
                <td class="px-4 py-3 whitespace-nowrap">${pesos(t.base)}</td>
                <td class="px-4 py-3 whitespace-nowrap">${abierto ? '' : pesos(t.resumen?.total)}</td>
                <td class="px-4 py-3 whitespace-nowrap">${abierto ? '' : `${pesos(t.contado)} <span class="text-xs text-gray-400">de ${pesos(t.esperado)}</span>`}</td>
                <td class="px-4 py-3 font-bold ${dif < 0 ? 'text-red-400' : dif > 0 ? 'text-yellow-400' : 'text-green-400'}">${abierto ? '' : dif < 0 ? `Faltan ${pesos(-dif)}` : dif > 0 ? `Sobran ${pesos(dif)}` : 'Cuadra'}
                    ${t.nota ? `<span class="block text-xs font-normal text-gray-300">${escapeHTML(t.nota)}</span>` : ''}</td></tr>`;
        }).join('') : '<tr><td colspan="6" class="text-center py-6 text-gray-400">Todavía no se ha abierto la caja.</td></tr>';
    }

    function exportar() {
        if (!ventas.length) return alert("No hay ventas para exportar en estas fechas.");
        // El apóstrofo evita que Excel ejecute como fórmula un texto que empiece por = + - @
        const celda = (c) => typeof c === 'number' ? String(c).replace('.', ',') : `"${String(c ?? '').replace(/^([=+\-@\t])/, "'$1").replace(/"/g, '""')}"`;
        const filas = [['Fecha', 'Recibo', 'Cajero', 'Artículo', 'Tipo', 'Cantidad', 'Precio', 'Subtotal', 'Pago', 'Estado', 'Nota']];
        ventas.forEach(v => (v.articulos || []).forEach(a => filas.push([fechaVenta(v).toLocaleString('es-CO'), v.id.slice(0, 6).toUpperCase(), v.vendedor_nombre,
            a.nombre, a.tipo || '', Number(a.cantidad), Number(a.precio), Number(a.subtotal ?? a.precio * a.cantidad),
            Object.entries(pagosDe(v)).map(([m, n]) => v.metodo_pago === 'Mixto' ? `${m} ${n}` : m).join(' + '), v.anulada ? 'Anulada' : 'Válida', v.nota || ''])));
        const enlace = document.createElement('a');
        enlace.href = URL.createObjectURL(new Blob(['﻿' + filas.map(f => f.map(celda).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
        enlace.download = `ventas-${el('ven-desde').value}-a-${el('ven-hasta').value}.csv`;
        enlace.click();
        setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
    }

    ['ven-desde', 'ven-hasta'].forEach(id => el(id).addEventListener('change', escucharPeriodo));
    el('ven-hoy').addEventListener('click', () => { el('ven-desde').value = el('ven-hasta').value = hoy(); escucharPeriodo(); });
    el('ven-mes').addEventListener('click', () => { el('ven-hasta').value = hoy(); el('ven-desde').value = hoy().slice(0, 8) + '01'; escucharPeriodo(); });
    el('ven-exportar').addEventListener('click', exportar);

    // ================= INICIO Y CIERRE DE SESIÓN =================
    window.detenerCaja = () => {
        [...escuchas, ...escuchasPeriodo].forEach(p => p());
        escuchas = []; escuchasPeriodo = [];
        articulos = []; ventas = []; movimientos = []; turnos = [];
    };

    window.iniciarCaja = () => {
        window.detenerCaja();
        escuchas.push(coleccion().onSnapshot(s => {
            articulos = s.docs.map(d => ({ id: d.id, ...d.data(), stock: d.data().stock ?? null })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
            pintarArticulos();
        }, error => {
            console.error("Error al cargar artículos de caja:", error);
            el('articulos-list').innerHTML = '<tr><td colspan="5" class="text-center py-10 text-red-400">No se pudieron cargar los artículos.</td></tr>';
        }));
        escuchas.push(db.collection('caja_turnos').orderBy('abierto_en', 'desc').limit(30).onSnapshot(s => {
            turnos = s.docs.map(d => d.data());
            pintarTurnos();
        }, error => console.error("Error al cargar cierres:", error)));
        el('ven-desde').value = el('ven-hasta').value = hoy();
        escucharPeriodo();
    };
})();
