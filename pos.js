// ============================================================
// POS.JS — Caja de IMPRESSION
// Versión: 4.0 — Artículos de caja, cobro guiado y turno con arqueo
// ============================================================

const firebaseConfig = {
    apiKey: "AIzaSyCpgNwZmq3rgC6ED9DZwWSRv9_DUxV3K-Y",
    authDomain: "impression-web-82c33.firebaseapp.com",
    projectId: "impression-web-82c33",
    storageBucket: "impression-web-82c33.firebasestorage.app",
    messagingSenderId: "622168477796",
    appId: "1:622168477796:web:2945f0a90ce92bdd4ecf71"
};

// La app lleva nombre propio para que la sesión de la caja no cierre la del panel
// de administración cuando ambos se usan en el mismo navegador.
const appCaja = firebase.initializeApp(firebaseConfig, 'caja');
const db = appCaja.firestore();
const auth = appCaja.auth();
// Guarda las ventas en el equipo si se cae el internet y las envía al volver.
db.enablePersistence({ synchronizeTabs: true }).catch(e => console.warn("Sin copia local:", e.code));

const ahoraServidor = () => firebase.firestore.FieldValue.serverTimestamp();
const estadoRef = db.collection('caja_estado').doc('actual');

// --- Utilidades ---
const getEl = (id) => document.getElementById(id);
const fmt = (n) => Number(n || 0).toLocaleString('es-CO');
const pesos = (n) => (n < 0 ? '-$' : '$') + fmt(Math.abs(n || 0));
const leerDinero = (input) => Number(input.value.replace(/\D/g, ''));
const redondear = (n) => Math.round(n * 100) / 100;
const codigoVenta = (id) => id.slice(0, 6).toUpperCase();
// Para buscar sin importar tildes ni mayúsculas
const normal = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function escapeHTML(str) {
    return String(str ?? '').replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

function conLimite(promesa, ms) {
    return Promise.race([promesa, new Promise((_, no) => setTimeout(() => no(new Error('tiempo')), ms))]);
}

let toastTimer;
function avisar(msg, ms = 3000) {
    const t = getEl('toast');
    t.innerText = msg;
    // popover lo deja por encima de las ventanas abiertas
    if (t.hidePopover) { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.hidePopover && t.matches(':popover-open') && t.hidePopover(), ms);
}

function errorEn(dlg, msg) { dlg.querySelector('.error').innerText = msg || ''; }

function abrirVentana(id) {
    const dlg = getEl(id);
    const form = dlg.querySelector('form');
    if (form) { form.reset(); errorEn(dlg); }
    if (!dlg.open) dlg.showModal();
    return dlg;
}

// Evita registros dobles por doble clic mientras se guarda
async function conBoton(btn, texto, tarea) {
    if (btn.disabled) return;
    const original = btn.innerText;
    btn.disabled = true;
    btn.innerText = texto;
    try { return await tarea(); } finally { btn.disabled = false; btn.innerText = original; }
}

// --- Estado ---
let loggedUser = null;
let articulos = { pos_articulos: [], productos: [], catalogo: [] };
let cargadas = new Set();
let cart = [];
let turno = null;          // { id, base, abierto_en, abierto_por }
let turnoId;               // undefined: cargando, null: caja cerrada
let lastSale = null;
let currentTab = 'todos';
let pendientes = 0;        // ventas y movimientos por enviar
let escuchas = [];
let itemEnCurso = null;

// ============================================================
// 1. ACCESO: EQUIPO Y PIN
// ============================================================
let pinFailures = 0;
let pinLockUntil = 0;
const MAX_PIN_FAILURES = 5;

const MENSAJES = [
    "¡Hoy es un gran día para impresionar!", "Tu energía mueve el negocio. ¡A vender!",
    "Cada cliente que atiendes es una oportunidad de brillar.", "Sonríe, eres la primera cara de IMPRESSION.",
    "Los grandes días empiezan con mucha actitud.", "¡Tu trabajo hace la diferencia!",
    "Atención y amabilidad son nuestros mejores productos.", "¡Esta semana va a ser increíble!",
    "La calidad empieza desde el mostrador.", "Eres parte del equipo más creativo de Saravena.",
    "Un cliente bien atendido siempre vuelve.", "¡La caja te espera!"
];

// Sin sesión se pide vincular el equipo; con sesión se pide el PIN del cajero.
function mostrarAcceso(usuario) {
    getEl('form-device').hidden = !!usuario;
    getEl('pin-panel').hidden = !usuario;
    getEl('login-subtitle').innerText = usuario ? 'Escribe tu PIN' : 'Vincula este equipo con la cuenta de la caja';
    if (!usuario && loggedUser) salir();
    if (usuario) getEl('pin-display').focus();
}

async function vincularEquipo(e) {
    e.preventDefault();
    const clave = getEl('device-password');
    getEl('device-error').innerText = '';
    await conBoton(getEl('btn-device'), 'Vinculando...', async () => {
        try {
            await auth.signInWithEmailAndPassword(getEl('device-email').value.trim(), clave.value);
        } catch (error) {
            console.error("Error al vincular el equipo:", error.code);
            getEl('device-error').innerText = {
                'auth/network-request-failed': 'Sin conexión. Verifica el internet.',
                'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos.',
                'auth/user-disabled': 'La cuenta de la caja está desactivada.'
            }[error.code] || 'Correo o contraseña incorrectos.';
        } finally { clave.value = ''; }
    });
}

async function loginPin(e) {
    e.preventDefault();
    const input = getEl('pin-display');
    const error = getEl('login-error');
    const pin = input.value.trim();
    if (pin.length < 4) { error.innerText = "El PIN tiene mínimo 4 números."; return; }
    if (Date.now() < pinLockUntil) {
        error.innerText = `Demasiados intentos. Espera ${Math.ceil((pinLockUntil - Date.now()) / 1000)} segundos.`;
        return;
    }
    error.innerText = '';
    await conBoton(getEl('btn-login-pin'), 'Revisando...', async () => {
        try {
            const snap = await db.collection("pos_users").where("pin", "==", pin).limit(1).get();
            if (!snap.empty) {
                pinFailures = 0;
                loggedUser = { id: snap.docs[0].id, nombre: snap.docs[0].data().nombre || 'Cajero' };
                entrar();
            } else if (snap.metadata.fromCache) {
                error.innerText = "Sin conexión. Verifica el internet.";
            } else if (++pinFailures >= MAX_PIN_FAILURES) {
                pinLockUntil = Date.now() + 60_000;
                pinFailures = 0;
                error.innerText = "Demasiados intentos. Espera 60 segundos.";
            } else {
                error.innerText = `PIN incorrecto (${pinFailures} de ${MAX_PIN_FAILURES}).`;
            }
        } catch (err) {
            console.error("Error al verificar PIN:", err);
            error.innerText = err.code === 'permission-denied'
                ? "Este equipo no tiene permiso de caja. Avisa al administrador."
                : "Error de conexión. Verifica el internet.";
        } finally { input.value = ''; }
    });
}

function entrar() {
    getEl('login-screen').hidden = true;
    getEl('pos-screen').hidden = false;
    getEl('current-user-name').innerText = loggedUser.nombre;
    cart = cuentaGuardada();
    renderCart();
    renderGrid();
    escucharDatos();
    avisar(`¡Hola, ${loggedUser.nombre}! ${MENSAJES[Math.floor(Date.now() / 6048e5) % MENSAJES.length]}`);
    getEl('search-input').focus();
}

// Sale al PIN. El turno sigue abierto para el siguiente cajero.
function salir() {
    escuchas.forEach(parar => parar());
    escuchas = [];
    cargadas = new Set();
    loggedUser = turno = lastSale = null;
    turnoId = undefined;
    cart = [];
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    getEl('ticket').classList.remove('abierto');
    getEl('pos-screen').hidden = true;
    getEl('login-screen').hidden = false;
    getEl('login-error').innerText = '';
    getEl('pin-display').focus();
}

function cambiarCajero() {
    if (cart.length && !confirm("La cuenta en curso se borrará. ¿Cambiar de cajero?")) return;
    cart = [];
    guardarCuenta();
    salir();
}

// La cuenta en curso sobrevive si se recarga la página
function guardarCuenta() {
    try { localStorage.setItem('caja_cuenta', JSON.stringify({ cajero: loggedUser?.id, cart })); } catch (e) { /* sin espacio */ }
}
function cuentaGuardada() {
    try {
        const g = JSON.parse(localStorage.getItem('caja_cuenta'));
        return g && g.cajero === loggedUser.id ? g.cart : [];
    } catch (e) { return []; }
}

// ============================================================
// 2. DATOS EN VIVO: ARTÍCULOS Y TURNO
// ============================================================
function escucharDatos() {
    for (const col of ['pos_articulos', 'productos', 'catalogo']) {
        escuchas.push(db.collection(col).onSnapshot(snap => {
            articulos[col] = snap.docs.map(d => aArticulo(col, d.id, d.data()));
            cargadas.add(col);
            renderGrid();
        }, error => {
            console.error(`Error cargando ${col}:`, error);
            cargadas.add(col);
            renderGrid();
            avisar("No se pudieron cargar algunos artículos. Recarga la página.", 6000);
        }));
    }
    escuchas.push(estadoRef.onSnapshot(snap => {
        // Sin internet y sin copia local no se sabe si hay turno: esperar al servidor
        if (!snap.exists && snap.metadata.fromCache) return pintarTurno();
        const id = snap.exists ? snap.data().turno_id : null;
        if (id === turnoId) return;
        turnoId = id;
        turno = null;
        if (id) cargarTurno(id); else pedirApertura();
        pintarTurno();
    }, error => {
        console.error("Error leyendo la caja:", error);
        mostrarAviso("No se pudo leer el estado de la caja. Recarga la página.");
    }));
}

function aArticulo(col, id, d) {
    const web = col !== 'pos_articulos';
    const stock = d.stock === null || d.stock === undefined || d.stock === '' ? null : Number(d.stock);
    return {
        id, coleccion: col, nombre: String(d.nombre || 'Sin nombre').trim(), precio: Number(d.precio) || 0,
        tipo: web ? 'web' : d.tipo,
        // En la web los precios son "desde": la caja siempre los confirma
        libre: web || !!d.precio_libre || !(Number(d.precio) > 0),
        stock, minimo: Number(d.stock_minimo) || 0, codigo: String(d.codigo || ''), favorito: !!d.favorito,
        activo: d.activo !== false, origen: d.origen || null, unidad: d.unidad || ''
    };
}

async function cargarTurno(id) {
    try {
        const snap = await db.collection('caja_turnos').doc(id).get();
        if (turnoId !== id) return;
        turno = { id, ...snap.data() };
        if (getEl('dlg-apertura').open) getEl('dlg-apertura').close();
    } catch (error) {
        console.error("Error leyendo el turno:", error);
    }
    pintarTurno();
}

function pintarTurno() {
    const abierto = turno?.abierto_en?.toDate?.();
    getEl('estado-turno').innerText = turnoId
        ? `Caja abierta${abierto ? ' desde ' + abierto.toLocaleString('es-CO', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : ''}`
        : turnoId === null ? 'Caja cerrada' : 'Conectando...';
    ['btn-ventas', 'btn-movimiento', 'btn-cierre'].forEach(id => { getEl(id).disabled = !turnoId; });
    if (!navigator.onLine) {
        mostrarAviso(pendientes ? `Sin internet: ${pendientes} registro(s) guardado(s) en este equipo. Se enviarán solos; no borres los datos del navegador.`
            : "Sin internet. Puedes seguir vendiendo: las ventas se guardan en este equipo y se envían solas.");
    } else if (pendientes) {
        mostrarAviso(`Enviando ${pendientes} registro(s) pendiente(s)...`);
    } else if (abierto && abierto.toDateString() !== new Date().toDateString()) {
        mostrarAviso("La caja quedó abierta desde otro día. Ciérrala y ábrela de nuevo para separar las ventas.");
    } else mostrarAviso('');
    renderTotal();
}

function mostrarAviso(msg) {
    getEl('aviso').hidden = !msg;
    getEl('aviso').innerText = msg;
}

// Envía a Firestore. Si no hay internet queda guardado en el equipo y se sigue trabajando.
// Devuelve false cuando quedó pendiente; lanza el error si el servidor lo rechaza.
async function enviar(batch, descripcion) {
    let resuelta = false, enEspera = false;
    pendientes++;
    const envio = batch.commit().then(() => { resuelta = true; }, error => {
        if (enEspera) {
            console.error("Registro rechazado:", descripcion, error);
            alert(`Atención: no se pudo guardar "${descripcion}". Anótalo y avisa al administrador.`);
        }
        throw error;
    }).finally(() => { pendientes--; pintarTurno(); });
    envio.catch(() => {});
    try {
        await conLimite(envio, navigator.onLine ? 8000 : 300);
    } catch (error) {
        if (error.message !== 'tiempo') throw error;
        enEspera = true;
        pintarTurno();
    }
    return resuelta;
}

// ============================================================
// 3. VITRINA DE ARTÍCULOS
// ============================================================
function todosLosArticulos() {
    const propios = articulos.pos_articulos.filter(a => a.activo);
    // Un artículo traído de la web a la caja reemplaza al original, aunque esté oculto
    const traidos = new Set(articulos.pos_articulos.map(a => a.origen));
    const web = [...articulos.productos, ...articulos.catalogo].filter(a => !traidos.has(`${a.coleccion}/${a.id}`));
    const orden = (a, b) => b.favorito - a.favorito || a.nombre.localeCompare(b.nombre, 'es');
    return [...propios.sort(orden), ...web.sort(orden)];
}

const enCuenta = (a) => cart.reduce((s, l) => l.id === a.id && l.coleccion === a.coleccion ? s + l.cantidad : s, 0);
const disponible = (a) => a.stock === null ? Infinity : redondear(a.stock - enCuenta(a));
const buscarArticulo = (ref) => (articulos[ref.coleccion] || []).find(a => a.id === ref.id);

function filtrados() {
    const term = normal(getEl('search-input').value);
    const palabras = term.split(/\s+/);
    // Al escribir se busca en todo, sin importar la pestaña
    return todosLosArticulos().filter(a => term
        ? normal(a.codigo) === term || palabras.every(p => normal(a.nombre).includes(p))
        : currentTab === 'todos' || a.tipo === currentTab);
}

function renderGrid() {
    const grid = getEl('products-grid');
    const lista = filtrados();
    if (!lista.length) {
        const buscando = getEl('search-input').value.trim();
        grid.innerHTML = `<div class="vacio">${cargadas.size < 3 ? 'Cargando artículos...'
            : buscando ? `<b>No encontramos “${escapeHTML(buscando)}”</b>Usa “+ Otro cobro” para venderlo ahora.`
            : '<b>Aquí no hay artículos todavía</b>El administrador los agrega en el panel, en “Artículos de caja”.'}</div>`;
        return;
    }
    grid.innerHTML = lista.map(a => {
        const hay = disponible(a);
        const stock = a.stock === null ? '' : hay <= 0 ? '<small class="poco">Agotado</small>'
            : `<small class="${hay <= a.minimo ? 'poco' : ''}">Quedan ${fmt(hay)}</small>`;
        const precio = a.libre ? (a.precio ? `Desde ${pesos(a.precio)}` : 'Escribir precio') : pesos(a.precio);
        return `<button class="art" data-tipo="${escapeHTML(a.tipo)}" data-id="${escapeHTML(a.id)}" data-col="${a.coleccion}" ${hay <= 0 ? 'disabled' : ''}>
            <b>${a.favorito ? '★ ' : ''}${escapeHTML(a.nombre)}</b>
            <span>${precio}${a.unidad && !a.libre ? `<small>por ${escapeHTML(a.unidad)}</small>` : ''}${stock}</span></button>`;
    }).join('');
}

function tocarArticulo(a) {
    if (!a || disponible(a) <= 0) return;
    if (a.libre) return abrirItem(a);
    agregar(a, a.precio, 1);
}

// Enter o lector de código de barras
function buscarYAgregar(e) {
    e.preventDefault();
    const input = getEl('search-input');
    const term = normal(input.value);
    if (!term) return;
    const lista = filtrados();
    const elegido = lista.find(a => a.codigo && normal(a.codigo) === term) || (lista.length === 1 ? lista[0] : null);
    if (!elegido) return avisar(lista.length ? "Hay varios: toca el que buscas." : "No encontramos ese artículo.");
    if (disponible(elegido) <= 0) return avisar(`"${elegido.nombre}" está agotado.`);
    input.value = '';
    tocarArticulo(elegido);
    renderGrid();
}

// Ventana para precio variable (artículo) o para otro cobro (sin artículo)
function abrirItem(a) {
    itemEnCurso = a || null;
    abrirVentana('dlg-item');
    getEl('it-titulo').innerText = a ? a.nombre : 'Otro cobro';
    getEl('it-ayuda').innerText = a ? 'Confirma el precio y la cantidad.' : 'Para algo que no está en la lista.';
    getEl('it-campo-nombre').hidden = !!a;
    if (a?.precio) getEl('it-precio').value = fmt(a.precio);
    const foco = getEl(a ? 'it-precio' : 'it-nombre');
    foco.focus();
    foco.select();
}

function guardarItem(e) {
    e.preventDefault();
    const dlg = getEl('dlg-item');
    const nombre = itemEnCurso ? itemEnCurso.nombre : getEl('it-nombre').value.trim();
    const precio = leerDinero(getEl('it-precio'));
    const cantidad = redondear(Number(getEl('it-cantidad').value));
    if (!nombre) return errorEn(dlg, "Escribe qué se vende.");
    if (!precio) return errorEn(dlg, "Escribe el precio.");
    if (!(cantidad > 0)) return errorEn(dlg, "Escribe la cantidad.");
    if (itemEnCurso && disponible(itemEnCurso) < cantidad) return errorEn(dlg, `Solo quedan ${fmt(disponible(itemEnCurso))}.`);
    agregar(itemEnCurso || { id: 'manual', coleccion: 'manual', nombre, stock: null, libre: true }, precio, cantidad);
    dlg.close();
    getEl('search-input').focus();
}

// ============================================================
// 4. CUENTA
// ============================================================
function agregar(a, precio, cantidad) {
    const igual = cart.find(l => l.id === a.id && l.coleccion === a.coleccion && l.precio === precio && l.nombre === a.nombre);
    if (igual) igual.cantidad = redondear(igual.cantidad + cantidad);
    else cart.push({ id: a.id, coleccion: a.coleccion, nombre: a.nombre, precio, cantidad });
    cambioCuenta();
}

function cambioCuenta() {
    guardarCuenta();
    renderCart();
    renderGrid();
}

function ponerCantidad(i, cantidad) {
    const linea = cart[i];
    if (!linea) return;
    cantidad = redondear(cantidad);
    if (!Number.isFinite(cantidad) || cantidad < 0) return renderCart();
    const a = buscarArticulo(linea);
    const maximo = a && a.stock !== null ? redondear(disponible(a) + linea.cantidad) : Infinity;
    if (cantidad > maximo) {
        avisar(`Solo hay ${fmt(maximo)} de "${linea.nombre}".`);
        cantidad = Math.max(maximo, 0);
    }
    if (cantidad === 0) cart.splice(i, 1); else linea.cantidad = cantidad;
    cambioCuenta();
}

const subtotal = (l) => Math.round(l.precio * l.cantidad);
const totalCuenta = () => cart.reduce((s, l) => s + subtotal(l), 0);

function renderCart() {
    getEl('cart-items').innerHTML = cart.length ? cart.map((l, i) => `
        <div class="linea">
            <div><b>${escapeHTML(l.nombre)}</b><button class="quitar" data-i="${i}" data-quitar aria-label="Quitar ${escapeHTML(l.nombre)}">×</button></div>
            <div>
                <div class="cant">
                    <button data-i="${i}" data-mas="-1" aria-label="Uno menos">−</button>
                    <input type="number" min="0" step="any" value="${l.cantidad}" data-i="${i}" aria-label="Cantidad de ${escapeHTML(l.nombre)}">
                    <button data-i="${i}" data-mas="1" aria-label="Uno más">+</button>
                </div>
                <div style="text-align:right"><strong>${pesos(subtotal(l))}</strong><br><span class="ayuda">${pesos(l.precio)} c/u</span></div>
            </div>
        </div>`).join('')
        : '<div class="vacio"><b>La cuenta está vacía</b>Toca un artículo para agregarlo.</div>';
    renderTotal();
}

function renderTotal() {
    const total = totalCuenta();
    getEl('cart-total').innerText = pesos(total);
    getEl('btn-checkout').disabled = !cart.length || !turnoId;
    getEl('btn-vaciar').hidden = !cart.length;
    getEl('ver-ticket').hidden = !cart.length;
    getEl('ver-ticket').innerText = `Ver cuenta · ${pesos(total)}`;
    if (!cart.length) getEl('ticket').classList.remove('abierto');
}

// ============================================================
// 5. COBRO
// ============================================================
let metodo = 'Efectivo';
let metodoResto = 'Nequi';

function abrirCobro() {
    if (!cart.length) return;
    if (!turnoId) return pedirApertura();
    metodo = 'Efectivo';
    metodoResto = 'Nequi';
    abrirVentana('dlg-cobro');
    getEl('co-total').innerText = pesos(totalCuenta());
    pintarCobro();
    getEl('co-recibido').focus();
}

// Efectivo que corresponde a la venta (sin contar el cambio)
const parteEfectivo = () => metodo === 'Efectivo' ? totalCuenta() : metodo === 'Mixto' ? leerDinero(getEl('co-parte')) : 0;

function pintarCobro() {
    const marcar = (caja, valor) => getEl(caja).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.metodo === valor));
    marcar('co-metodos', metodo);
    marcar('co-resto', metodoResto);
    getEl('co-mixto').hidden = metodo !== 'Mixto';
    const efectivo = parteEfectivo();
    const total = totalCuenta();
    getEl('co-efectivo').hidden = !efectivo;

    // Sugerir los billetes con los que normalmente se paga ese valor
    const sugeridos = [...new Set([1000, 2000, 5000, 10000, 20000, 50000, 100000].map(b => Math.ceil(efectivo / b) * b))]
        .filter(v => v > efectivo).sort((a, b) => a - b).slice(0, 5);
    getEl('co-billetes').innerHTML = efectivo ? `<button type="button" data-valor="0">Exacto</button>` +
        sugeridos.map(v => `<button type="button" data-valor="${v}">${pesos(v)}</button>`).join('') : '';

    const caja = getEl('co-cambio');
    const [texto, valor] = caja.children;
    const recibido = leerDinero(getEl('co-recibido')) || efectivo;
    const falta = efectivo - recibido;
    const mixtoMal = metodo === 'Mixto' && (efectivo <= 0 || efectivo >= total);
    caja.classList.toggle('falta', falta > 0);
    if (metodo === 'Mixto' && efectivo > 0 && !mixtoMal && falta <= 0) {
        texto.innerText = recibido > efectivo ? `${metodoResto}: ${pesos(total - efectivo)} · Cambio` : `Por ${metodoResto}`;
        valor.innerText = pesos(recibido > efectivo ? recibido - efectivo : total - efectivo);
    } else {
        texto.innerText = falta > 0 ? 'Faltan' : 'Cambio';
        valor.innerText = pesos(Math.abs(falta));
    }
    caja.hidden = !efectivo || mixtoMal;
    getEl('co-guardar').disabled = falta > 0 || mixtoMal;
}

async function registrarVenta(e) {
    e.preventDefault();
    const dlg = getEl('dlg-cobro');
    errorEn(dlg);
    if (!cart.length || !loggedUser || !turnoId) return;
    await conBoton(getEl('co-guardar'), 'Guardando...', async () => {
        const total = totalCuenta();
        const efectivo = parteEfectivo();
        const recibido = efectivo ? (leerDinero(getEl('co-recibido')) || efectivo) : 0;
        const pagos = metodo === 'Mixto' ? { Efectivo: efectivo, [metodoResto]: total - efectivo } : { [metodo]: total };
        const ref = db.collection("ventas").doc();
        const batch = db.batch();
        const descuentos = new Map();
        const lineas = cart.map(l => {
            const a = buscarArticulo(l);
            const controla = !!a && a.stock !== null;
            if (controla) {
                const ruta = `${l.coleccion}/${l.id}`;
                descuentos.set(ruta, redondear((descuentos.get(ruta) || 0) + l.cantidad));
            }
            return {
                id: l.id, coleccion: l.coleccion, tipo: a?.tipo || 'manual', nombre: l.nombre,
                precio: l.precio, cantidad: l.cantidad, subtotal: subtotal(l), controla_stock: controla
            };
        });
        const venta = {
            turno_id: turnoId, vendedor_id: loggedUser.id, vendedor_nombre: loggedUser.nombre,
            total, metodo_pago: metodo, pagos, recibido, nota: getEl('co-nota').value.trim(), articulos: lineas,
            // Hora del equipo: si se vendió sin internet, timestamp es la hora de envío
            fecha_equipo: new Date()
        };
        batch.set(ref, { ...venta, timestamp: ahoraServidor() });
        descuentos.forEach((n, ruta) => batch.update(db.doc(ruta), { stock: firebase.firestore.FieldValue.increment(-n) }));

        try {
            const enviada = await enviar(batch, `venta ${codigoVenta(ref.id)} por ${pesos(total)}`);
            lastSale = { id: ref.id, ...venta };
            cart = [];
            cambioCuenta();
            dlg.close();
            mostrarListo(enviada, recibido - efectivo);
        } catch (error) {
            console.error("Error al registrar la venta:", error);
            errorEn(dlg, error.code === 'permission-denied'
                ? "No se guardó la venta: la caja está cerrada o este equipo no tiene permiso."
                : "No se guardó la venta. Inténtalo de nuevo.");
        }
    });
    pintarCobro();
}

function mostrarListo(enviada, cambio) {
    getEl('li-titulo').innerText = enviada ? 'Venta registrada' : 'Venta guardada en este equipo';
    getEl('li-detalle').innerText = `${pesos(lastSale.total)} · ${textoPago(lastSale)} · Recibo ${codigoVenta(lastSale.id)}`
        + (enviada ? '' : '. Se enviará sola cuando vuelva el internet.');
    getEl('li-cambio').hidden = !(cambio > 0);
    getEl('li-cambio').lastElementChild.innerText = pesos(cambio);
    getEl('dlg-listo').showModal();
    getEl('li-nueva').focus();
}

const textoPago = (v) => v.metodo_pago !== 'Mixto' ? v.metodo_pago
    : Object.entries(v.pagos || {}).map(([m, n]) => `${m} ${pesos(n)}`).join(' + ');

function imprimir(v) {
    const fecha = v.fecha_equipo?.toDate ? v.fecha_equipo.toDate() : new Date(v.fecha_equipo);
    const efectivo = v.pagos?.Efectivo || 0;
    const fila = (a, b) => `<div class="f"><span>${escapeHTML(a)}</span><span>${escapeHTML(b)}</span></div>`;
    getEl('ticket-print').innerHTML = `
        <div class="c"><strong style="font-size:16px">IMPRESSION Corporativo</strong><br>Cr. 16 No. 26-45 · Saravena, Arauca<br>
        ${escapeHTML(fecha.toLocaleString('es-CO'))}<br>Recibo ${codigoVenta(v.id)} · ${escapeHTML(v.vendedor_nombre)}</div><hr>
        ${v.articulos.map(a => fila(`${fmt(a.cantidad)} x ${a.nombre}`, pesos(a.subtotal))).join('')}<hr>
        <strong style="font-size:15px">${fila('TOTAL', pesos(v.total))}</strong>
        ${fila('Pago', textoPago(v))}
        ${v.recibido > efectivo ? fila('Recibido', pesos(v.recibido)) + fila('Cambio', pesos(v.recibido - efectivo)) : ''}
        ${v.nota ? `<div>Nota: ${escapeHTML(v.nota)}</div>` : ''}<hr>
        <div class="c">¡Gracias por su compra!<br>impressioncolombia.com<br><small>Comprobante interno. No es factura.</small></div>`;
    window.print();
}

// ============================================================
// 6. TURNO: APERTURA, MOVIMIENTOS, CIERRE
// ============================================================
function pedirApertura() {
    if (!loggedUser || getEl('dlg-apertura').open) return;
    abrirVentana('dlg-apertura');
    getEl('ap-base').focus();
}

async function abrirCaja(e) {
    e.preventDefault();
    const dlg = getEl('dlg-apertura');
    errorEn(dlg);
    await conBoton(e.submitter || dlg.querySelector('.btn-accion'), 'Abriendo...', async () => {
        const ref = db.collection('caja_turnos').doc();
        const datos = { estado: 'abierto', base: leerDinero(getEl('ap-base')), abierto_por: loggedUser.nombre, abierto_por_id: loggedUser.id };
        try {
            await conLimite(db.runTransaction(async tx => {
                const actual = await tx.get(estadoRef);
                if (actual.exists && actual.data().turno_id) return; // otro equipo la abrió primero
                tx.set(ref, { ...datos, abierto_en: ahoraServidor() });
                tx.set(estadoRef, { turno_id: ref.id });
            }), 15000);
            dlg.close();
            avisar("Caja abierta. ¡Buenas ventas!");
            getEl('search-input').focus();
        } catch (error) {
            console.error("Error al abrir la caja:", error);
            errorEn(dlg, error.code === 'permission-denied' ? "Este equipo no tiene permiso para abrir la caja."
                : "No se pudo abrir. Para abrir la caja se necesita internet.");
        }
    });
}

async function guardarMovimiento(e) {
    e.preventDefault();
    const dlg = getEl('dlg-movimiento');
    const tipo = dlg.querySelector('[data-tipo-mov][aria-pressed="true"]').dataset.tipoMov;
    const monto = leerDinero(getEl('mo-monto'));
    const motivo = getEl('mo-motivo').value.trim();
    if (!monto) return errorEn(dlg, "Escribe el valor.");
    if (!motivo) return errorEn(dlg, "Escribe el motivo.");
    errorEn(dlg);
    await conBoton(e.submitter || dlg.querySelector('.btn-accion'), 'Guardando...', async () => {
        const batch = db.batch();
        batch.set(db.collection('caja_movimientos').doc(), {
            turno_id: turnoId, tipo, monto, motivo, vendedor_id: loggedUser.id, vendedor_nombre: loggedUser.nombre, timestamp: ahoraServidor()
        });
        try {
            await enviar(batch, `${tipo} de ${pesos(monto)}: ${motivo}`);
            dlg.close();
            avisar(`${tipo === 'salida' ? 'Salida' : 'Entrada'} de ${pesos(monto)} guardada.`);
        } catch (error) {
            console.error("Error en movimiento:", error);
            errorEn(dlg, "No se guardó. Inténtalo de nuevo.");
        }
    });
}

let ventasTurno = [];
async function verVentas() {
    const dlg = abrirVentana('dlg-ventas');
    const lista = getEl('ve-lista');
    lista.innerHTML = '<p class="ayuda">Cargando...</p>';
    try {
        const snap = await db.collection('ventas').where('turno_id', '==', turnoId).get();
        ventasTurno = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.fecha_equipo.toMillis() - a.fecha_equipo.toMillis());
        lista.innerHTML = ventasTurno.length ? ventasTurno.map((v, i) => `
            <div class="venta"><div class="${v.anulada ? 'anulada' : ''}"><strong>${pesos(v.total)}</strong> · ${escapeHTML(textoPago(v))}
                <small>${v.fecha_equipo.toDate().toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })} · ${codigoVenta(v.id)} · ${escapeHTML(v.articulos.map(a => `${fmt(a.cantidad)} ${a.nombre}`).join(', '))}</small></div>
                ${v.anulada ? '<span class="error">Anulada</span>' : `<button class="btn" data-imprimir="${i}">Imprimir</button>`}</div>`).join('')
            : '<p class="ayuda">Aún no hay ventas en este turno.</p>';
    } catch (error) {
        console.error("Error leyendo ventas:", error);
        lista.innerHTML = '<p class="error">No se pudieron cargar las ventas.</p>';
    }
    dlg.scrollTop = 0;
}

let cierre = null;

// Suma lo registrado en el servidor, no lo que recuerda este equipo: puede haber más de una caja.
async function calcularCierre() {
    const delServidor = { source: 'server' };
    const [t, ventas, movs] = await Promise.all([
        db.collection('caja_turnos').doc(turnoId).get(delServidor),
        db.collection('ventas').where('turno_id', '==', turnoId).get(delServidor),
        db.collection('caja_movimientos').where('turno_id', '==', turnoId).get(delServidor)
    ]);
    const r = { base: t.data().base, ventas: 0, anuladas: 0, total: 0, medios: {}, entradas: 0, salidas: 0 };
    ventas.forEach(d => {
        const v = d.data();
        if (v.anulada) { r.anuladas++; return; }
        r.ventas++;
        r.total += v.total;
        Object.entries(v.pagos).forEach(([m, n]) => { r.medios[m] = (r.medios[m] || 0) + n; });
    });
    movs.forEach(d => { r[d.data().tipo === 'entrada' ? 'entradas' : 'salidas'] += d.data().monto; });
    return { id: turnoId, resumen: r, esperado: r.base + (r.medios.Efectivo || 0) + r.entradas - r.salidas };
}

async function abrirCierre() {
    if (cart.length) return avisar("Hay una cuenta sin cobrar. Cóbrala o vacíala antes de cerrar.");
    const dlg = abrirVentana('dlg-cierre');
    const tabla = getEl('ci-resumen');
    cierre = null;
    getEl('ci-guardar').disabled = true;
    getEl('ci-diferencia').hidden = true;
    tabla.innerHTML = '<tr><td>Calculando...</td></tr>';
    try {
        // Las ventas hechas sin internet deben llegar antes de sumar
        await conLimite(db.waitForPendingWrites(), 10000);
        cierre = await conLimite(calcularCierre(), 15000);
    } catch (error) {
        console.error("Error calculando el cierre:", error);
        tabla.innerHTML = '';
        return errorEn(dlg, "Para cerrar la caja se necesita internet. Revisa la conexión e inténtalo de nuevo.");
    }
    const { resumen: r, esperado } = cierre;
    const fila = (a, b, clase = '') => `<tr class="${clase}"><td>${escapeHTML(a)}</td><td>${pesos(b)}</td></tr>`;
    tabla.innerHTML = fila(`Ventas del turno (${r.ventas})`, r.total, 'fuerte')
        + Object.entries(r.medios).filter(([m]) => m !== 'Efectivo').map(([m, n]) => fila(m, n)).join('')
        + fila('Efectivo por ventas', r.medios.Efectivo || 0) + fila('Dinero al abrir', r.base)
        + (r.entradas ? fila('Entradas', r.entradas) : '') + (r.salidas ? fila('Salidas', -r.salidas) : '')
        + fila('Debe haber en el cajón', esperado, 'fuerte');
    getEl('ci-contado').focus();
    pintarDiferencia();
}

function pintarDiferencia() {
    const input = getEl('ci-contado');
    const hay = !!cierre && input.value !== '';
    const caja = getEl('ci-diferencia');
    caja.hidden = !hay;
    getEl('ci-guardar').disabled = !hay;
    if (!hay) return;
    const dif = leerDinero(input) - cierre.esperado;
    caja.classList.toggle('falta', dif < 0);
    caja.firstElementChild.innerText = dif === 0 ? 'Cuadra exacto' : dif > 0 ? 'Sobran' : 'Faltan';
    caja.lastElementChild.innerText = dif === 0 ? '✓' : pesos(Math.abs(dif));
}

async function guardarCierre(e) {
    e.preventDefault();
    const dlg = getEl('dlg-cierre');
    if (!cierre || getEl('ci-contado').value === '') return;
    errorEn(dlg);
    await conBoton(getEl('ci-guardar'), 'Cerrando...', async () => {
        try {
            // Si otra caja vendió mientras se contaba, hay que volver a revisar
            const ahora = await conLimite(calcularCierre(), 15000);
            if (JSON.stringify(ahora) !== JSON.stringify(cierre)) {
                await abrirCierre();
                return errorEn(dlg, "Hubo movimientos mientras contabas. Revisa los totales y cuenta de nuevo.");
            }
            const contado = leerDinero(getEl('ci-contado'));
            await conLimite(db.runTransaction(async tx => {
                const actual = await tx.get(estadoRef);
                if (actual.data().turno_id !== cierre.id) throw new Error('ya cerrada');
                tx.update(db.collection('caja_turnos').doc(cierre.id), {
                    estado: 'cerrado', cerrado_por: loggedUser.nombre, cerrado_por_id: loggedUser.id, cerrado_en: ahoraServidor(),
                    contado, esperado: cierre.esperado, diferencia: contado - cierre.esperado, resumen: cierre.resumen,
                    nota: getEl('ci-nota').value.trim()
                });
                tx.set(estadoRef, { turno_id: null });
            }), 15000);
            salir();
            avisar("Caja cerrada. ¡Buen trabajo!", 5000);
        } catch (error) {
            console.error("Error al cerrar la caja:", error);
            errorEn(dlg, error.message === 'ya cerrada' ? "Otro equipo ya cerró la caja." : "No se pudo cerrar la caja. Revisa el internet e inténtalo de nuevo.");
        }
    });
    if (dlg.open) pintarDiferencia();
}

// ============================================================
// 7. EVENTOS
// ============================================================
getEl('form-device').addEventListener('submit', vincularEquipo);
getEl('login-form-pin').addEventListener('submit', loginPin);
getEl('teclado').addEventListener('click', e => {
    const b = e.target.closest('button[type="button"]');
    if (!b) return;
    const input = getEl('pin-display');
    input.value = 'borrar' in b.dataset ? input.value.slice(0, -1) : (input.value + b.innerText).slice(0, 6);
});
getEl('btn-unlink').addEventListener('click', () => {
    if (confirm("Para volver a usar la caja aquí necesitarás el correo y la contraseña. ¿Desvincular este equipo?")) auth.signOut();
});

getEl('category-tabs').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    currentTab = b.dataset.tab;
    getEl('search-input').value = '';
    getEl('category-tabs').querySelectorAll('button').forEach(t => t.setAttribute('aria-pressed', t === b));
    renderGrid();
    getEl('products-grid').scrollTop = 0;
});
getEl('search-input').addEventListener('input', renderGrid);
getEl('form-buscar').addEventListener('submit', buscarYAgregar);
getEl('products-grid').addEventListener('click', e => {
    const b = e.target.closest('.art');
    if (b) tocarArticulo(buscarArticulo({ id: b.dataset.id, coleccion: b.dataset.col }));
});
getEl('btn-otro').addEventListener('click', () => abrirItem());
getEl('form-item').addEventListener('submit', guardarItem);

getEl('cart-items').addEventListener('click', e => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    const i = Number(b.dataset.i);
    ponerCantidad(i, 'quitar' in b.dataset ? 0 : Math.max(cart[i].cantidad + Number(b.dataset.mas), 0));
});
getEl('cart-items').addEventListener('change', e => { if (e.target.dataset.i) ponerCantidad(Number(e.target.dataset.i), Number(e.target.value || NaN)); });
getEl('btn-vaciar').addEventListener('click', () => {
    if (confirm("¿Vaciar la cuenta?")) { cart = []; cambioCuenta(); }
});
getEl('ver-ticket').addEventListener('click', () => getEl('ticket').classList.add('abierto'));
getEl('cerrar-ticket').addEventListener('click', () => getEl('ticket').classList.remove('abierto'));

getEl('btn-checkout').addEventListener('click', abrirCobro);
getEl('form-cobro').addEventListener('submit', registrarVenta);
getEl('co-metodos').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    metodo = b.dataset.metodo;
    getEl('co-recibido').value = '';
    pintarCobro();
    if (metodo === 'Mixto') getEl('co-parte').focus();
});
getEl('co-resto').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) { metodoResto = b.dataset.metodo; pintarCobro(); }
});
getEl('co-billetes').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    getEl('co-recibido').value = Number(b.dataset.valor) ? fmt(b.dataset.valor) : '';
    pintarCobro();
});
getEl('li-imprimir').addEventListener('click', () => imprimir(lastSale));
getEl('li-nueva').addEventListener('click', () => getEl('dlg-listo').close());
getEl('dlg-listo').addEventListener('close', () => getEl('search-input').focus());

getEl('form-apertura').addEventListener('submit', abrirCaja);
getEl('ap-salir').addEventListener('click', cambiarCajero);
getEl('dlg-apertura').addEventListener('cancel', e => e.preventDefault());
getEl('btn-movimiento').addEventListener('click', () => {
    abrirVentana('dlg-movimiento');
    getEl('mo-tipo').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tipoMov === 'salida'));
    getEl('mo-monto').focus();
});
getEl('mo-tipo').addEventListener('click', e => {
    const elegido = e.target.closest('button');
    if (elegido) getEl('mo-tipo').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === elegido));
});
getEl('form-movimiento').addEventListener('submit', guardarMovimiento);
getEl('btn-ventas').addEventListener('click', verVentas);
getEl('ve-lista').addEventListener('click', e => {
    const b = e.target.closest('[data-imprimir]');
    if (b) imprimir(ventasTurno[b.dataset.imprimir]);
});
getEl('btn-cierre').addEventListener('click', abrirCierre);
getEl('form-cierre').addEventListener('submit', guardarCierre);
getEl('btn-salir').addEventListener('click', cambiarCajero);

// Campos de dinero: solo números, con puntos de miles mientras se escribe
document.addEventListener('input', e => {
    if (!('dinero' in e.target.dataset)) return;
    const n = e.target.value.replace(/\D/g, '').slice(0, 10);
    e.target.value = n === '' ? '' : fmt(n);
    if (e.target.closest('#dlg-cobro')) pintarCobro();
    if (e.target.id === 'ci-contado') pintarDiferencia();
});
document.querySelectorAll('[data-cerrar]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
document.addEventListener('keydown', e => {
    if (!loggedUser || document.querySelector('dialog[open]')) return;
    if (e.key === 'F2') { e.preventDefault(); getEl('search-input').focus(); }
    if (e.key === 'F4') { e.preventDefault(); abrirCobro(); }
});
window.addEventListener('online', pintarTurno);
window.addEventListener('offline', pintarTurno);
window.addEventListener('beforeunload', e => { if (pendientes) e.preventDefault(); });

auth.onAuthStateChanged(mostrarAcceso);
