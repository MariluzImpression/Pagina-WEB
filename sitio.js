// ============================================================
// SITIO.JS — Lógica compartida por index.html y catalogo.html
// Cada bloque actúa solo si su contenedor existe en la página.
// ============================================================
(function () {
    'use strict';

    const WHATSAPP = '573026093879';
    const CLAVE_CARRITO = 'impression_carrito_v1';
    const $ = (id) => document.getElementById(id);
    const esInicio = !!$('productos-container');

    // --- Utilidades ---
    function escapeHTML(str) {
        if (str === null || str === undefined) return '';
        return String(str).replace(/[&<>'"]/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
        }[c]));
    }
    const pesos = (n) => (Number(n) || 0).toLocaleString('es-CO');
    const normalizar = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const iconos = () => { if (window.lucide) lucide.createIcons(); };
    const abrirWhatsApp = (mensaje) =>
        window.open(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(mensaje)}`, '_blank', 'noopener');

    // ============================================================
    // 1. INTERFAZ GENERAL
    // ============================================================
    iconos();

    // La pantalla de carga se retira al estar lista la página, sin esperar a todas las fotos
    const preloader = $('preloader');
    if (preloader) {
        setTimeout(() => {
            preloader.style.opacity = '0';
            setTimeout(() => { preloader.style.display = 'none'; }, 600);
        }, 500);
    }

    // Aparición de elementos al entrar en pantalla
    const observadorReveal = new IntersectionObserver((entradas) => {
        entradas.forEach(e => {
            if (!e.isIntersecting) return;
            e.target.classList.add('active');
            observadorReveal.unobserve(e.target);
        });
    }, { rootMargin: '0px 0px -60px 0px' });

    // Cloudinary entrega una copia ligera con solo cambiar la dirección; el original no se toca.
    // Si el video no es de Cloudinary, se usa tal cual.
    const VIDEO_CLOUDINARY = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\/)(v\d+\/.+)\.\w+$/;

    // Las tarjetas miden hasta unos 400 px: 720 sobra en pantallas normales, y los
    // celulares y pantallas de alta definición reciben 1080 para no perder nitidez.
    const ANCHO_TARJETA = Math.min(window.innerWidth, 400) * (window.devicePixelRatio || 1) > 720 ? 1080 : 720;

    function videoLigero(url, ajustes) {
        return String(url || '').replace(VIDEO_CLOUDINARY, `$1c_limit,vc_h264,${ajustes}/$2.mp4`);
    }

    function portadaVideo(url) {
        return VIDEO_CLOUDINARY.test(url || '') ? url.replace(VIDEO_CLOUDINARY, `$1so_0,q_auto,c_limit,w_${ANCHO_TARJETA}/$2.jpg`) : '';
    }

    // Si la copia ligera falla, reproduce el original una sola vez
    function usarOriginalSiFalla(video, original) {
        video.addEventListener('error', () => { video.src = original; video.play().catch(() => {}); }, { once: true });
    }

    // Los videos se descargan y reproducen solo mientras se ven
    const observadorVideo = new IntersectionObserver((entradas) => {
        entradas.forEach(e => {
            if (e.isIntersecting) e.target.play().catch(() => {});
            else e.target.pause();
        });
    });

    function activarContenido(raiz) {
        raiz.querySelectorAll('.reveal:not(.active)').forEach(el => observadorReveal.observe(el));
        raiz.querySelectorAll('video[data-auto]').forEach(v => {
            observadorVideo.observe(v);
            if (v.dataset.original !== v.getAttribute('src')) usarOriginalSiFalla(v, v.dataset.original);
        });
        raiz.querySelectorAll('img[data-respaldo]').forEach(img => {
            const usarRespaldo = () => { img.onerror = null; img.src = img.dataset.respaldo; };
            if (!img.getAttribute('src') || (img.complete && !img.naturalWidth && img.loading !== 'lazy')) usarRespaldo();
            else img.onerror = usarRespaldo;
        });
        iconos();
    }
    activarContenido(document);

    // Barra superior al desplazarse
    const glass = document.querySelector('#navbar .glass');
    if (glass) {
        const navbar = $('navbar');
        const ajustarBarra = () => {
            const abajo = window.scrollY > 50;
            navbar.classList.toggle('py-2', abajo);
            navbar.classList.toggle('py-4', !abajo);
            glass.classList.toggle('bg-black/80', abajo);
            glass.classList.toggle('shadow-lg', abajo);
            glass.classList.toggle('bg-gray-900/40', !abajo);
        };
        window.addEventListener('scroll', ajustarBarra, { passive: true });
        ajustarBarra();
    }

    // Menú móvil
    const menuMovil = $('mobile-menu');
    if (menuMovil) {
        $('mobile-menu-toggle')?.addEventListener('click', () => menuMovil.classList.add('open'));
        $('close-mobile-menu')?.addEventListener('click', () => menuMovil.classList.remove('open'));
        menuMovil.querySelectorAll('.mobile-link').forEach(a =>
            a.addEventListener('click', () => menuMovil.classList.remove('open')));
    }

    // Desplazamiento suave (delegado: incluye enlaces cargados desde Firebase)
    document.addEventListener('click', (e) => {
        const enlace = e.target.closest('a[href^="#"]');
        if (!enlace) return;
        const destino = enlace.getAttribute('href');
        const elemento = destino === '#' ? null : $(destino.slice(1));
        if (destino !== '#' && !elemento) return;
        e.preventDefault();
        if (elemento) elemento.scrollIntoView({ behavior: 'smooth' });
        else window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    const mes = $('current-month');
    if (mes) mes.textContent = new Date().toLocaleDateString('es-CO', { month: 'long' });

    // ============================================================
    // 2. CARRITO (se conserva al cambiar de página o recargar)
    // ============================================================
    const articulos = new Map(); // clave "coleccion/id" -> datos del artículo mostrado
    let carrito = leerCarrito();

    const panelCarrito = $('cart-sidebar');
    const fondoCarrito = $('cart-overlay');
    const botonPedido = $('checkout-btn');

    function leerCarrito() {
        try {
            const datos = JSON.parse(localStorage.getItem(CLAVE_CARRITO));
            return Array.isArray(datos)
                ? datos.filter(i => i && i.clave && i.nombre && Number.isFinite(i.precio) && i.cantidad > 0)
                : [];
        } catch (e) {
            return [];
        }
    }

    function guardarCarrito() {
        try { localStorage.setItem(CLAVE_CARRITO, JSON.stringify(carrito)); } catch (e) { /* modo privado */ }
        pintarCarrito();
    }

    function mostrarCarrito(abrir) {
        if (!panelCarrito || !fondoCarrito) return;
        panelCarrito.classList.toggle('open', abrir);
        if (abrir) fondoCarrito.classList.remove('hidden');
        setTimeout(() => {
            const abierto = panelCarrito.classList.contains('open');
            fondoCarrito.style.opacity = abierto ? '1' : '0';
            if (!abierto) setTimeout(() => {
                if (!panelCarrito.classList.contains('open')) fondoCarrito.classList.add('hidden');
            }, 300);
        }, 10);
    }

    function agregarAlCarrito(clave) {
        const articulo = articulos.get(clave);
        if (!articulo) return;
        const existente = carrito.find(i => i.clave === clave);
        if (existente) existente.cantidad++;
        else carrito.push({ clave, nombre: articulo.nombre, precio: articulo.precio, cantidad: 1 });
        guardarCarrito();
        mostrarCarrito(true);
    }

    function cambiarCantidad(clave, delta) {
        const item = carrito.find(i => i.clave === clave);
        if (!item) return;
        item.cantidad += delta;
        if (item.cantidad <= 0) carrito = carrito.filter(i => i !== item);
        guardarCarrito();
    }

    // Al cargar una colección: registra sus artículos y actualiza precios guardados en el carrito
    function registrar(coleccion, lista, sufijo = '') {
        lista.forEach(d => {
            d.clave = `${coleccion}/${d.id}`;
            articulos.set(d.clave, {
                nombre: `${d.nombre || 'Artículo'}${sufijo}`,
                desc: d.desc || '',
                precio: Number(d.precio) || 0,
                categoria: d.categoria || '',
                imagen: d.imagen || '',
                tipo: d.tipo_media
            });
        });
        const antes = JSON.stringify(carrito);
        carrito = carrito.filter(i => !i.clave.startsWith(coleccion + '/') || articulos.has(i.clave));
        carrito.forEach(i => {
            const vigente = articulos.get(i.clave);
            if (vigente) { i.precio = vigente.precio; i.nombre = vigente.nombre; }
        });
        if (antes !== JSON.stringify(carrito)) guardarCarrito();
    }

    function pintarCarrito() {
        const lista = $('cart-items');
        const totalEl = $('cart-total');
        if (!lista || !totalEl) return;

        const total = carrito.reduce((s, i) => s + i.precio * i.cantidad, 0);
        const unidades = carrito.reduce((s, i) => s + i.cantidad, 0);

        lista.innerHTML = carrito.length ? carrito.map(i => `
            <div class="flex gap-4 p-3 bg-gray-900 rounded-xl border border-gray-800">
                <div class="w-16 h-16 bg-gray-800 rounded-lg flex items-center justify-center flex-shrink-0">
                    <i data-lucide="package" class="w-8 h-8 text-gray-600"></i>
                </div>
                <div class="flex-1 flex flex-col justify-between">
                    <div class="flex justify-between items-start">
                        <h4 class="text-sm font-bold text-white line-clamp-1 pr-2">${escapeHTML(i.nombre)}</h4>
                        <button data-cantidad="${-i.cantidad}" data-clave="${escapeHTML(i.clave)}" aria-label="Quitar del carrito" class="text-gray-500 hover:text-brand-pink transition-colors">
                            <i data-lucide="trash-2" class="w-4 h-4"></i>
                        </button>
                    </div>
                    <div class="flex justify-between items-center mt-2">
                        <span class="text-brand-yellow font-bold text-sm">$${pesos(i.precio)}</span>
                        <div class="flex items-center gap-2 bg-black rounded-lg p-1">
                            <button data-cantidad="-1" data-clave="${escapeHTML(i.clave)}" aria-label="Restar uno" class="w-6 h-6 flex items-center justify-center text-gray-400 hover:text-white rounded bg-gray-800 hover:bg-gray-700 transition-colors">-</button>
                            <span class="text-xs w-4 text-center">${i.cantidad}</span>
                            <button data-cantidad="1" data-clave="${escapeHTML(i.clave)}" aria-label="Sumar uno" class="w-6 h-6 flex items-center justify-center text-gray-400 hover:text-white rounded bg-gray-800 hover:bg-gray-700 transition-colors">+</button>
                        </div>
                    </div>
                </div>
            </div>`).join('')
            : '<div class="text-center text-gray-500 mt-10">Tu carrito está vacío</div>';

        totalEl.textContent = pesos(total);
        [$('cart-count'), $('mobile-cart-count')].forEach(b => {
            if (!b) return;
            b.style.opacity = unidades ? '1' : '0';
            b.textContent = unidades;
        });
        if (botonPedido) {
            botonPedido.disabled = !carrito.length;
            botonPedido.classList.toggle('opacity-50', !carrito.length);
            botonPedido.classList.toggle('cursor-not-allowed', !carrito.length);
        }
        iconos();
    }

    [$('cart-toggle'), $('mobile-cart-toggle')].forEach(b => b?.addEventListener('click', () => mostrarCarrito(true)));
    [$('close-cart'), fondoCarrito].forEach(b => b?.addEventListener('click', () => mostrarCarrito(false)));

    botonPedido?.addEventListener('click', () => {
        if (!carrito.length) return;
        const total = carrito.reduce((s, i) => s + i.precio * i.cantidad, 0);
        const lineas = carrito.map(i => `- ${i.cantidad}x ${i.nombre} ($${pesos(i.precio)} c/u) = $${pesos(i.precio * i.cantidad)}`);
        abrirWhatsApp(`Hola IMPRESSION, deseo solicitar la aprobación del siguiente pedido:\n\n${lineas.join('\n')}\n\n*Valor Total: $${pesos(total)} COP*\n\nPor favor, confírmenme la disponibilidad y los medios de pago para proceder. ¡Gracias!`);
    });

    // Un solo manejador para todas las tarjetas. Los datos salen de "articulos", nunca del HTML,
    // así los nombres con comillas y las descripciones con saltos de línea funcionan.
    document.addEventListener('click', (e) => {
        const cantidad = e.target.closest('[data-cantidad]');
        if (cantidad) return cambiarCantidad(cantidad.dataset.clave, Number(cantidad.dataset.cantidad));
        const agregar = e.target.closest('[data-agregar]');
        if (agregar) return agregarAlCarrito(agregar.dataset.agregar);
        const abrir = e.target.closest('[data-abrir]');
        if (abrir) abrirDetalle(abrir.dataset.abrir);
    });

    pintarCarrito();

    // ============================================================
    // 3. DETALLE DE PRODUCTO
    // ============================================================
    const modal = $('product-modal');

    function abrirDetalle(clave) {
        const a = articulos.get(clave);
        if (!a || !modal) return;
        $('modal-title').textContent = a.nombre;
        $('modal-desc').innerText = a.desc;
        $('modal-price').textContent = `$${pesos(a.precio)} COP`;
        $('modal-category').textContent = a.categoria;

        const marco = $('modal-media-container');
        marco.innerHTML = '';
        if (a.imagen) {
            const medio = document.createElement(a.tipo === 'video' ? 'video' : 'img');
            medio.className = 'w-full h-full object-contain';
            if (a.tipo === 'video') { medio.controls = true; medio.autoplay = true; medio.playsInline = true; }
            else medio.alt = a.nombre;
            medio.src = a.tipo === 'video' ? videoLigero(a.imagen, 'q_auto:best,w_1080') : a.imagen;
            if (a.tipo === 'video') {
                medio.poster = portadaVideo(a.imagen);
                if (medio.src !== a.imagen) usarOriginalSiFalla(medio, a.imagen);
            }
            marco.appendChild(medio);
        } else {
            marco.innerHTML = '<div class="w-full h-full flex items-center justify-center text-gray-500"><i data-lucide="image" class="w-20 h-20"></i></div>';
            iconos();
        }

        $('modal-add-cart-btn').onclick = () => { cerrarDetalle(); agregarAlCarrito(clave); };
        modal.classList.remove('hidden');
        setTimeout(() => modal.classList.remove('opacity-0'), 10);
    }

    function cerrarDetalle() {
        if (!modal || modal.classList.contains('hidden')) return;
        modal.classList.add('opacity-0');
        setTimeout(() => {
            modal.classList.add('hidden');
            $('modal-media-container').innerHTML = '';
        }, 300);
    }
    window.closeProductModal = cerrarDetalle;

    modal?.addEventListener('click', (e) => { if (e.target === modal) cerrarDetalle(); });
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        cerrarDetalle();
        if (panelCarrito?.classList.contains('open')) mostrarCarrito(false);
        menuMovil?.classList.remove('open');
    });

    // ============================================================
    // 4. FORMULARIO DE CONTACTO (llega por WhatsApp)
    // ============================================================
    $('form-contacto')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const d = new FormData(e.target);
        const servicio = e.target.elements.servicio;
        const lineas = [
            'Hola IMPRESSION, quiero cotizar un proyecto.', '',
            `Nombre: ${d.get('nombre').trim()}`,
            d.get('correo').trim() && `Correo: ${d.get('correo').trim()}`,
            servicio.value && `Servicio: ${servicio.selectedOptions[0].text}`,
            '', d.get('mensaje').trim()
        ];
        abrirWhatsApp(lineas.filter(l => l || l === '').join('\n'));
    });

    // ============================================================
    // 5. TARJETAS
    // ============================================================
    const COLORES = ['brand-yellow', 'brand-pink', 'brand-blue', 'brand-orange', 'brand-purple'];

    function media(d, clases, texto) {
        const src = escapeHTML(d.imagen || '');
        if (d.tipo_media === 'video') return `<video data-auto src="${escapeHTML(videoLigero(d.imagen, `q_auto,w_${ANCHO_TARJETA},ac_none`))}" data-original="${src}" poster="${escapeHTML(portadaVideo(d.imagen))}" loop muted playsinline preload="none" class="${clases}"></video>`;
        return `<img src="${src}" data-respaldo="https://placehold.co/400x300?text=IMPRESSION" loading="lazy" decoding="async" alt="${escapeHTML(texto)}" class="${clases}">`;
    }

    function precioConAnterior(d, clase) {
        return `${Number(d.precio_old) > Number(d.precio) ? `<span class="text-[10px] text-gray-500 line-through">$${pesos(d.precio_old)}</span>` : '<span class="text-[10px] text-gray-500 opacity-0">.</span>'}
            <span class="${clase} font-bold text-white">$${pesos(d.precio)} <span class="text-xs font-normal text-gray-400">COP</span></span>`;
    }

    function tarjetaServicio(d, n) {
        const color = COLORES.includes(d.color) ? d.color : null;
        return `
            <div class="glass p-8 rounded-2xl hover:-translate-y-2 transition-transform duration-300 group reveal" style="transition-delay:${Math.min(n, 5) * 100}ms">
                <div class="w-14 h-14 rounded-xl bg-brand-dark flex items-center justify-center border-2 mb-6 ${color ? `group-hover:border-${color}` : 'border-gray-800'} transition-colors overflow-hidden">
                    ${media(d, 'w-full h-full object-cover', d.titulo)}
                </div>
                <h3 class="text-xl font-heading font-bold mb-3">${escapeHTML(d.titulo)}</h3>
                <p class="text-gray-400 text-sm leading-relaxed mb-6">${escapeHTML(d.desc)}</p>
                <a href="#contacto" class="${color ? `text-${color}` : 'text-white'} text-sm font-semibold flex items-center gap-2 hover:gap-3 transition-all">
                    Saber más <i data-lucide="arrow-right" class="w-4 h-4"></i>
                </a>
            </div>`;
    }

    function tarjetaPromocion(p, n) {
        const azul = n % 2 === 1;
        const color = azul ? 'brand-blue' : 'brand-yellow';
        return `
            <div class="bg-gray-900/80 rounded-2xl p-6 border border-gray-800 hover:border-${color} transition-all duration-300 relative group hover:shadow-[0_0_20px_rgba(${azul ? '0,191,255' : '255,240,0'},0.15)]">
                <div class="absolute top-4 right-4 bg-${color} ${azul ? 'text-white' : 'text-black animate-pulse shadow-[0_0_10px_rgba(255,0,127,0.5)]'} text-xs font-bold px-3 py-1 rounded-full">${escapeHTML(p.descuento)}</div>
                <div class="flex gap-4 mb-4 items-start">
                    <div class="w-16 h-16 rounded-xl bg-brand-dark flex flex-shrink-0 items-center justify-center border border-${color}/30 overflow-hidden group-hover:scale-105 transition-transform">
                        ${media(p, 'w-full h-full object-cover', p.nombre)}
                    </div>
                    <div>
                        <h3 class="text-xl font-bold text-white mb-1 group-hover:text-${color} transition-colors">${escapeHTML(p.nombre)}</h3>
                        <p class="text-xs text-gray-400 leading-relaxed">${escapeHTML(p.desc)}</p>
                    </div>
                </div>
                <div class="flex justify-between items-end mt-6 pt-4 border-t border-gray-800">
                    <div class="flex flex-col">${precioConAnterior(p, 'text-2xl')}</div>
                    <button data-agregar="${escapeHTML(p.clave)}" class="px-5 py-2.5 rounded-xl bg-gray-800 hover:bg-${color} text-white hover:text-black font-bold transition-colors flex items-center gap-2">
                        Añadir <i data-lucide="shopping-cart" class="w-4 h-4"></i>
                    </button>
                </div>
            </div>`;
    }

    function tarjetaProducto(p, n) {
        const color = ['brand-pink', 'brand-blue', 'brand-yellow', 'brand-orange'][n % 4];
        const amarillo = color === 'brand-yellow';
        return `
            <div data-abrir="${escapeHTML(p.clave)}" class="glass rounded-2xl overflow-hidden group hover:-translate-y-2 transition-transform duration-300 border border-gray-800 hover:border-${color}/50 w-[80vw] md:w-[350px] shrink-0 snap-center cursor-pointer">
                <div class="h-48 bg-gray-900 relative overflow-hidden">
                    <div class="absolute inset-0 bg-gray-800 flex items-center justify-center overflow-hidden">
                        ${media(p, 'w-full h-full object-cover', p.nombre)}
                    </div>
                    <div class="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end p-4">
                        <span class="text-xs ${amarillo ? 'text-black' : 'text-white'} bg-${color}/80 px-2 py-1 rounded">${escapeHTML(p.categoria)}</span>
                    </div>
                </div>
                <div class="p-5">
                    <h3 class="text-lg font-bold mb-1 group-hover:text-${color} transition-colors">${escapeHTML(p.nombre)}</h3>
                    <p class="text-gray-500 text-xs mb-4 line-clamp-2">${escapeHTML(p.desc)}</p>
                    <div class="flex justify-between items-end">
                        <div class="flex flex-col">${precioConAnterior(p, 'text-xl')}</div>
                        <button data-agregar="${escapeHTML(p.clave)}" aria-label="Añadir al carrito" class="w-10 h-10 rounded-xl bg-gray-800 hover:bg-${color} text-white ${amarillo ? 'hover:text-black' : ''} flex items-center justify-center transition-colors">
                            <i data-lucide="plus" class="w-5 h-5"></i>
                        </button>
                    </div>
                </div>
            </div>`;
    }

    function tarjetaCatalogo(c) {
        const clases = 'w-full h-full object-cover group-hover:scale-110 transition-transform duration-500';
        return `
            <div data-abrir="${escapeHTML(c.clave)}" class="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden relative group cursor-pointer hover:border-brand-green/50 transition-colors">
                <div class="aspect-square relative overflow-hidden bg-gray-800">
                    ${c.imagen ? media(c, clases, c.nombre) : '<div class="w-full h-full flex items-center justify-center text-gray-500"><i data-lucide="image" class="w-10 h-10"></i></div>'}
                </div>
                <div class="p-4">
                    <span class="text-xs text-brand-green font-bold uppercase tracking-wider mb-1 block">${escapeHTML(c.categoria || 'Otros')}</span>
                    <h4 class="text-white font-bold truncate group-hover:text-brand-green transition-colors">${escapeHTML(c.nombre)}</h4>
                    <p class="text-brand-green font-bold mt-2 mb-4">$${pesos(c.precio)}</p>
                    <button data-agregar="${escapeHTML(c.clave)}" class="w-full py-2 bg-gray-800 hover:bg-brand-green text-white hover:text-black font-bold rounded-lg transition-colors flex items-center justify-center gap-2">
                        Añadir <i data-lucide="shopping-cart" class="w-4 h-4"></i>
                    </button>
                </div>
            </div>`;
    }

    const tarjetaVerTodos = (total) => `
        <a href="catalogo.html" class="bg-gray-900 border border-brand-green/30 rounded-xl overflow-hidden relative group cursor-pointer hover:border-brand-green transition-all duration-300 flex flex-col items-center justify-center p-8 text-center min-h-[300px] hover:-translate-y-2 shadow-lg hover:shadow-[0_0_20px_rgba(0,255,127,0.2)]">
            <div class="w-16 h-16 rounded-full bg-gray-800 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform group-hover:bg-brand-green/20">
                <i data-lucide="arrow-right" class="w-8 h-8 text-brand-green"></i>
            </div>
            <h4 class="text-white font-bold text-xl mb-2 group-hover:text-brand-green transition-colors">Ver Todos</h4>
            <p class="text-gray-400 text-sm">Explora el inventario completo de ${total} artículos.</p>
        </a>`;

    const tarjetaGaleria = (d) => `
        <div class="w-64 md:w-80 h-48 md:h-64 rounded-2xl overflow-hidden relative group shrink-0 border border-gray-800 hover:border-brand-purple transition-all duration-500 hover:scale-[1.25] hover:z-50 cursor-pointer shadow-[0_0_15px_rgba(0,0,0,0.5)] hover:shadow-[0_0_40px_rgba(138,43,226,0.8)]">
            ${media(d, 'w-full h-full object-cover group-hover:scale-110 transition-all duration-500 brightness-90 group-hover:brightness-110', d.titulo || 'Trabajo realizado por IMPRESSION')}
            <div class="absolute inset-0 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-4">
                <p class="text-white font-bold text-sm truncate w-full">${escapeHTML(d.titulo)}</p>
            </div>
        </div>`;

    const aviso = (texto) => `<div class="col-span-full w-full text-center py-10 text-gray-500">${texto}</div>`;

    // ============================================================
    // 6. CARGA DE DATOS DESDE FIREBASE
    // ============================================================
    let db = null;
    try {
        firebase.initializeApp({
            apiKey: "AIzaSyCpgNwZmq3rgC6ED9DZwWSRv9_DUxV3K-Y",
            authDomain: "impression-web-82c33.firebaseapp.com",
            projectId: "impression-web-82c33",
            storageBucket: "impression-web-82c33.firebasestorage.app",
            messagingSenderId: "622168477796",
            appId: "1:622168477796:web:2945f0a90ce92bdd4ecf71"
        });
        db = firebase.firestore();
    } catch (e) {
        console.error("Firebase no está disponible:", e);
    }

    // Más recientes primero. Se ordena aquí porque orderBy omitiría documentos antiguos sin fecha.
    async function leer(coleccion) {
        if (!db) throw new Error("Sin conexión con la base de datos");
        const snap = await db.collection(coleccion).get();
        const fecha = (d) => (d.timestamp && d.timestamp.toMillis ? d.timestamp.toMillis() : 0);
        return snap.docs.map(doc => ({ ...doc.data(), id: doc.id })).sort((a, b) => fecha(b) - fecha(a));
    }

    async function cargar(idContenedor, coleccion, vacio, pintar) {
        const contenedor = $(idContenedor);
        if (!contenedor) return;
        try {
            const lista = await leer(coleccion);
            if (lista.length) pintar(contenedor, lista);
            else contenedor.innerHTML = aviso(vacio);
        } catch (error) {
            console.error(`Error al cargar ${coleccion}:`, error);
            contenedor.innerHTML = aviso('No pudimos cargar esta sección. Revisa tu conexión y recarga la página.');
        }
        activarContenido(contenedor);
    }

    // Filtros de "Productos Destacados": buscan en categoría, nombre y descripción
    const FILTROS = {
        gigantografia: ['gigantograf', 'gran formato', 'plotter', 'pendon', 'banner', 'vinilo', 'lona', 'aviso', 'senaliz'],
        papeleria: ['papel', 'tarjeta', 'volante', 'oficina', 'cuaderno', 'talonario', 'factur', 'sticker', 'carpeta'],
        merchandising: ['merch', 'promocional', 'mug', 'taza', 'camiseta', 'gorra', 'termo', 'llavero', 'lapicero', 'sublim']
    };
    let destacados = [];

    function pintarDestacados(filtro) {
        const contenedor = $('productos-container');
        const claves = FILTROS[filtro];
        const lista = claves
            ? destacados.filter(p => {
                const texto = normalizar(`${p.categoria} ${p.nombre} ${p.desc}`);
                return claves.some(c => texto.includes(c));
            })
            : destacados.slice(0, 10);
        contenedor.innerHTML = lista.length ? lista.map(tarjetaProducto).join('') : aviso('No hay productos destacados en esta categoría por ahora.');
        contenedor.scrollTo({ left: 0 });
        activarContenido(contenedor);
    }

    const botonesFiltro = document.querySelectorAll('[data-filtro]');
    botonesFiltro.forEach(boton => boton.addEventListener('click', () => {
        botonesFiltro.forEach(b => {
            const activo = b === boton;
            b.setAttribute('aria-pressed', activo);
            ['bg-white', 'text-black', 'hover:bg-gray-200'].forEach(c => b.classList.toggle(c, activo));
            ['border', 'border-gray-700', 'text-gray-300'].forEach(c => b.classList.toggle(c, !activo));
        });
        if (destacados.length) pintarDestacados(boton.dataset.filtro);
    }));

    // Las secciones se piden en paralelo: cada una aparece en cuanto llega
    cargar('servicios-container', 'servicios', 'Pronto agregaremos nuevos servicios.', (c, lista) => {
        c.innerHTML = lista.map(tarjetaServicio).join('');
    });
    cargar('promociones-container', 'promociones', 'No hay promociones activas en este momento.', (c, lista) => {
        registrar('promociones', lista, ' (Promo)');
        c.innerHTML = lista.map(tarjetaPromocion).join('');
    });
    cargar('productos-container', 'productos', 'No hay productos destacados.', (c, lista) => {
        registrar('productos', lista);
        destacados = lista;
        pintarDestacados(document.querySelector('[data-filtro][aria-pressed="true"]')?.dataset.filtro);
    });
    cargar('catalogo-container', 'catalogo', 'Pronto agregaremos nuestro catálogo completo.', (c, lista) => {
        registrar('catalogo', lista);
        const visibles = esInicio ? lista.slice(0, 7) : lista;
        c.innerHTML = visibles.map(tarjetaCatalogo).join('') + (visibles.length < lista.length ? tarjetaVerTodos(lista.length) : '');
    });
    cargar('galeria-marquee-container', 'galeria', 'Pronto verás nuestros mejores trabajos aquí.', (c, lista) => {
        // La animación recorre la mitad del ancho: se repite lo justo para cubrir la pantalla sin saltos
        const porMitad = Math.max(1, Math.ceil(window.innerWidth / (lista.length * 280)));
        c.innerHTML = lista.map(tarjetaGaleria).join('').repeat(porMitad * 2);
    }).then(() => {
        const c = $('galeria-marquee-container');
        if (c && !c.querySelector('img, video')) c.classList.remove('animate-marquee', 'w-max');
    });

    // ============================================================
    // 7. CARRUSEL DE PRODUCTOS
    // ============================================================
    const carrusel = $('productos-container');
    if (carrusel) {
        const mover = (px) => carrusel.scrollBy({ left: px, behavior: 'smooth' });
        $('prev-btn')?.addEventListener('click', () => mover(-350));
        $('next-btn')?.addEventListener('click', () => mover(350));

        // Un único temporizador: antes, cada toque en el celular sumaba otro y el carrusel se aceleraba
        let temporizador = null;
        const detener = () => { clearInterval(temporizador); temporizador = null; };
        const iniciar = () => {
            detener();
            temporizador = setInterval(() => {
                if (document.hidden) return;
                const fin = carrusel.scrollWidth - carrusel.clientWidth;
                if (carrusel.scrollLeft >= fin - 10) carrusel.scrollTo({ left: 0, behavior: 'smooth' });
                else mover(350);
            }, 4000);
        };
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            iniciar();
            carrusel.addEventListener('mouseenter', detener);
            carrusel.addEventListener('mouseleave', iniciar);
            carrusel.addEventListener('touchstart', detener, { passive: true });
            carrusel.addEventListener('touchend', iniciar, { passive: true });
        }
    }
})();
