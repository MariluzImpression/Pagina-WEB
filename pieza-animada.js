// ============================================================
// PIEZA-ANIMADA.JS — Anuncio vertical con movimiento
// Lo usan la TV (en vivo, a la resolución de la pantalla), la vista previa del panel
// y contenido/generar.mjs, que lo graba como Reel. Un solo diseño para los tres.
// Solo mueve transform, opacity y clip-path, que el TV anima sin esfuerzo.
// El CSS describe el cuadro final: si el navegador no anima, se ve completo y quieto.
// ============================================================
(() => {
    const COLORES = { rosa: '#FF007F', azul: '#00BFFF', amarillo: '#FFF000', naranja: '#FF8C00' };
    const EFECTOS = ['revelar', 'collage', 'ritmo'];
    const SUAVE = 'cubic-bezier(.16,1,.3,1)';

    // Medidas en em: 1em = 1 % del ancho, así la pieza se ve igual a cualquier tamaño
    const CSS = `
.pa { position: absolute; top: 0; left: 0; width: 100%; height: 100%; overflow: hidden; background: #050505; color: #fff; font-family: Montserrat, Arial, sans-serif; text-align: left; }
.pa * { box-sizing: border-box; margin: 0; }
.pa-fondo { position: absolute; left: 0; right: 0; top: 0; background: var(--c); transform-origin: 50% 0; }
.pa-foto { position: absolute; overflow: hidden; }
.pa-foto img { display: block; width: 100%; height: 100%; }
.pa-linea { position: absolute; left: 0; width: 100%; height: 1.2em; background: var(--c); transform-origin: 0 50%; }
.pa-texto { position: absolute; left: 6em; right: 6em; }
.pa-titulo { font-weight: 800; line-height: 1.08; letter-spacing: -.02em; }
.pa-palabra { display: inline-block; overflow: hidden; vertical-align: top; padding: .04em .04em .14em 0; margin: 0 0 -.12em 0; }
.pa-palabra > span { display: inline-block; }
.pa-fuerte > span { color: var(--c); }
.pa-apoyo { font-weight: 600; font-size: 4.1em; line-height: 1.3; color: #e8e8e8; padding-top: .55em; }
.pa-precio { display: inline-block; background: var(--c); color: var(--t); font-weight: 800; font-size: 6em; line-height: 1.1; padding: .22em .5em; margin-top: .45em; }
.pa-pie { position: absolute; left: 6em; right: 6em; display: flex; align-items: center; justify-content: space-between; }
.pa-pie img { height: 7.4em; }
.pa-pie span { font-weight: 800; font-size: 3.5em; white-space: nowrap; }
.pa-collage .pa-foto { background: #fff; padding: 1.8em; box-shadow: 0 2em 5em rgba(0,0,0,.45); }
.pa-rodante { position: absolute; left: 0; white-space: nowrap; font-weight: 800; font-size: 15em; line-height: 1; color: var(--c); opacity: .26; }
.pa-cinta { position: absolute; width: 22em; height: 5.4em; background: rgba(255,255,255,.72); }
.pa.pa-video { background: transparent; }
.pa-video .pa-linea { left: 6em; width: 20em; }
.pa-sombra { position: absolute; left: 0; right: 0; bottom: 0; background: linear-gradient(to top, rgba(0,0,0,.85), rgba(0,0,0,.62) 60%, rgba(0,0,0,0)); }`;

    const crear = (clase, padre, etiqueta = 'div') => {
        const e = document.createElement(etiqueta);
        e.className = clase;
        padre.appendChild(e);
        return e;
    };

    function partir(titulo, texto) {
        const palabras = String(texto).trim().split(/\s+/);
        // La palabra más larga lleva el color: suele ser la que dice de qué se trata
        const fuerte = palabras.reduce((m, p, i) => p.length > palabras[m].length ? i : m, 0);
        return palabras.map((p, i) => {
            const caja = crear('pa-palabra' + (i === fuerte ? ' pa-fuerte' : ''), titulo, 'span');
            const dentro = document.createElement('span');
            dentro.textContent = p;
            caja.appendChild(dentro);
            titulo.appendChild(document.createTextNode(' '));
            return dentro;
        });
    }

    const cargar = (img, src) => new Promise((si, no) => {
        img.onload = () => si(img);
        img.onerror = () => no(new Error('No se pudo cargar la imagen de la pieza'));
        img.src = src;
    });

    // datos: foto, titular, apoyo, precio, color, efecto; sobreVideo: sin foto ni fondo, para ponerla encima de un video
    // opciones: logo, arriba y abajo (parte de la altura que debe quedar libre), segundos
    async function montar(contenedor, datos, { logo = 'logo.png', arriba = .05, abajo = .12, segundos = 9, pausada = false, rodante = true } = {}) {
        const efecto = EFECTOS.includes(datos.efecto) ? datos.efecto : 'revelar';
        const color = COLORES[datos.color] || COLORES.rosa;
        const W = contenedor.clientWidth, H = contenedor.clientHeight, em = W / 100, alto = H / em;
        if (!document.getElementById('pa-css')) {
            const s = document.createElement('style');
            s.id = 'pa-css';
            s.textContent = CSS;
            document.head.appendChild(s);
        }
        const raiz = document.createElement('div');
        const sobre = !!datos.sobreVideo;
        raiz.className = 'pa pa-' + efecto + (sobre ? ' pa-video' : '');
        raiz.style.fontSize = em + 'px';
        raiz.style.setProperty('--c', color);
        raiz.style.setProperty('--t', datos.color === 'rosa' ? '#fff' : '#050505');
        const sombra = sobre && crear('pa-sombra', raiz);
        const fondo = crear('pa-fondo', raiz), foto = crear('pa-foto', raiz), img = crear('', foto, 'img');
        if (sobre) { fondo.remove(); foto.remove(); }
        const linea = crear('pa-linea', raiz), texto = crear('pa-texto', raiz);
        const titulo = crear('pa-titulo', texto), apoyo = crear('pa-apoyo', texto);
        const pie = crear('pa-pie', raiz), marca = crear('', pie, 'img'), tel = crear('', pie, 'span');
        const palabras = partir(titulo, datos.titular);
        apoyo.textContent = datos.apoyo;
        tel.textContent = 'WhatsApp 302 609 3879';
        let precio = null;
        if (datos.precio) {
            precio = crear('pa-precio', texto);
            precio.textContent = datos.precio;
        }
        await Promise.all([sobre || cargar(img, datos.foto), cargar(marca, logo)]);
        if (document.fonts && document.fonts.load) await Promise.all(['800 40px Montserrat', '600 40px Montserrat'].map(f => document.fonts.load(f).catch(() => {})));

        // ---------- Distribución: la foto completa arriba, el texto debajo ----------
        const top = alto * arriba, piso = alto * (1 - abajo), forma = img.naturalWidth / img.naturalHeight;
        contenedor.replaceChildren(raiz);
        pie.style.top = (piso - 9) + 'em';
        let tam = 11.5;
        const altoTexto = () => { titulo.style.fontSize = tam + 'em'; return texto.offsetHeight / em; };
        let cabe, anchoFoto = 0;
        if (sobre) {
            // El video se ve completo: el texto ocupa a lo sumo el 45 % de abajo, sobre una sombra
            while (tam > 6.5 && (altoTexto() > (piso - top) * .45 || titulo.scrollWidth > titulo.clientWidth)) tam -= .4;
            const y = piso - 12 - altoTexto();
            texto.style.top = y + 'em';
            linea.style.top = y - 3.5 + 'em';
            sombra.style.top = y - 30 + 'em';
            cabe = y - 3.5 >= top && titulo.scrollWidth <= titulo.clientWidth + 1 && pie.scrollWidth <= pie.clientWidth + 1;
        } else {
        const margen = efecto === 'collage' ? 8 : efecto === 'ritmo' ? 5 : 0;
        const anchoMax = 100 - margen * 2;
        // El título baja de tamaño hasta dejarle a la foto al menos la mitad del espacio
        while (tam > 6.5 && (piso - top - 16 - altoTexto() < (piso - top) * .5 || titulo.scrollWidth > titulo.clientWidth)) tam -= .4;
        const libre = piso - top - 18 - altoTexto();
        anchoFoto = Math.min(anchoMax, libre * forma);
        const altoFoto = anchoFoto / forma;
        const finFondo = top + (efecto === 'revelar' ? altoFoto : libre);
        const yFoto = efecto === 'revelar' ? top : top + (libre - altoFoto) / 2;
        Object.assign(foto.style, { width: anchoFoto + 'em', height: altoFoto + 'em', left: (100 - anchoFoto) / 2 + 'em', top: yFoto + 'em' });
        fondo.style.height = finFondo + 'em';
        linea.style.top = finFondo + 'em';
        const sobra = piso - 12 - (finFondo + 3) - altoTexto();
        texto.style.top = finFondo + 3 + Math.max(0, sobra) / 2 + 'em';

        cabe = sobra >= 0 && titulo.scrollWidth <= titulo.clientWidth + 1 && pie.scrollWidth <= pie.clientWidth + 1;
        }

        // ---------- Movimiento ----------
        const animaciones = [];
        const mover = (el, cuadros, delay, duration, easing = SUAVE) => {
            if (!el.animate) return;
            const a = el.animate(cuadros, { delay, duration, easing, fill: 'both' });
            if (pausada) a.pause();
            animaciones.push(a);
        };
        const total = segundos * 1000;
        const sacar = (inicio, paso, cuadros, dur = 620, easing = SUAVE) => palabras.forEach((p, i) => mover(p, cuadros(i), inicio + i * paso, dur, easing));

        if (sobre) {
            // El movimiento lo pone el video: aquí solo entran la sombra, la línea y las palabras
            mover(sombra, [{ opacity: 0 }, { opacity: 1 }], 0, 500, 'ease-out');
            mover(linea, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 300, 600);
            if (efecto === 'collage') sacar(300, 150, i => [{ transform: `translateY(170%) rotate(${i % 2 ? 9 : -9}deg)` }, { transform: 'translateY(0) rotate(0)' }], 360, 'steps(4,end)');
            else if (efecto === 'ritmo') {
                sacar(120, 170, () => [{ transform: 'scale(2.1)', opacity: 0 }, { transform: 'scale(.95)', opacity: 1, offset: .7 }, { transform: 'scale(1)', opacity: 1 }], 330, 'ease-out');
                titulo.querySelectorAll('.pa-palabra').forEach(c => { c.style.overflow = 'visible'; });
            } else sacar(220, 130, () => [{ transform: 'translateY(115%)' }, { transform: 'translateY(0)' }]);
        } else if (efecto === 'revelar') {
            // Empieza muy cerca del producto y se abre hasta mostrarlo completo
            mover(fondo, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], 0, 450);
            mover(foto, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)' }], 120, 800);
            mover(img, [{ transform: 'scale(1.7)', easing: SUAVE }, { transform: 'scale(1.1)', offset: .2, easing: 'linear' }, { transform: 'scale(1)', offset: .72 }, { transform: 'scale(1)' }], 120, total - 120, 'linear');
            mover(linea, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 500, 700);
            sacar(220, 130, () => [{ transform: 'translateY(115%)' }, { transform: 'translateY(0)' }]);
        } else if (efecto === 'collage') {
            // Recorte de papel que cae sobre la mesa y se mueve a saltos, como hecho a mano
            mover(fondo, [{ transform: 'translateY(-100%)' }, { transform: 'translateY(0)' }], 0, 500);
            const cinta = crear('pa-cinta', foto);
            Object.assign(cinta.style, { left: anchoFoto / 2 - 11 + 'em', top: '-2em' });
            foto.style.overflow = 'visible';
            foto.style.transform = 'rotate(-2deg)';
            mover(foto, [
                { transform: 'translateY(-130%) rotate(-16deg) scale(1.15)', easing: 'cubic-bezier(.3,0,.4,1)' },
                { transform: 'translateY(0) rotate(2.4deg) scale(1.04)', offset: .075, easing: 'ease-out' },
                { transform: 'translateY(0) rotate(-2deg) scale(1)', offset: .1, easing: 'steps(1,end)' },
                { transform: 'translateY(-.5%) rotate(-.8deg) scale(1.01)', offset: .28, easing: 'steps(1,end)' },
                { transform: 'translateY(0) rotate(1.2deg) scale(1.02)', offset: .46, easing: 'steps(1,end)' },
                { transform: 'translateY(.5%) rotate(-1deg) scale(1.01)', offset: .64, easing: 'steps(1,end)' },
                { transform: 'translateY(0) rotate(-2deg) scale(1)', offset: .82 }, { transform: 'rotate(-2deg)' }
            ], 150, total - 150, 'linear');
            mover(cinta, [{ transform: 'rotate(-5deg) scaleX(0)' }, { transform: 'rotate(3deg) scaleX(1)' }], 1050, 260);
            cinta.style.transform = 'rotate(3deg)';
            mover(linea, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 350, 500, 'steps(6,end)');
            sacar(450, 150, i => [{ transform: `translateY(170%) rotate(${i % 2 ? 9 : -9}deg)` }, { transform: 'translateY(0) rotate(0)' }], 360, 'steps(4,end)');
        } else {
            // Golpes cortos: primero el mensaje, luego la foto entra y se desplaza
            mover(fondo, [{ transform: 'scaleY(1.9)' }, { transform: 'scaleY(1)' }], 250, 700);
            mover(foto, [{ transform: 'translateX(110%) scale(1.08)', easing: SUAVE }, { transform: 'translateX(0) scale(1.08)', offset: .13, easing: 'ease-in-out' }, { transform: 'translateX(0) scale(1)', offset: .6 }, { transform: 'scale(1)' }], 650, total - 650, 'linear');
            mover(linea, [{ transform: 'translateX(-100%)' }, { transform: 'translateX(0)' }], 600, 600);
            sacar(120, 170, () => [{ transform: 'scale(2.1)', opacity: 0 }, { transform: 'scale(.95)', opacity: 1, offset: .7 }, { transform: 'scale(1)', opacity: 1 }], 330, 'ease-out');
            titulo.querySelectorAll('.pa-palabra').forEach(c => { c.style.overflow = 'visible'; });
        }
        if (rodante && !sobre) {
            // Franja continua: mantiene vivo el cuadro cuando ya se leyó todo
            const r = crear('pa-rodante', raiz);
            r.textContent = `${titulo.querySelector('.pa-fuerte').textContent.replace(/[¿?¡!.,:]/g, '')} · `.repeat(8);
            r.style.top = (piso + (alto - piso) / 2) / 15 - .5 + 'em';
            mover(r, [{ transform: 'translateX(0)' }, { transform: `translateX(-${60 / 15}em)` }], 0, total, 'linear');
        }
        const finTitulo = 900 + palabras.length * 150;
        mover(apoyo, [{ transform: 'translateY(1em)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1 }], finTitulo + 150, 600);
        if (precio) {
            precio.style.transformOrigin = '0 50%';
            mover(precio, [{ transform: 'scale(0) rotate(-6deg)' }, { transform: 'scale(1.12) rotate(2deg)', offset: .55 }, { transform: 'scale(1) rotate(0)' }], finTitulo + 650, 520, 'ease-out');
        }
        mover(marca, [{ transform: 'translateX(-30%)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], finTitulo + 850, 600);
        mover(tel, [{ transform: 'translateX(20%)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], finTitulo + 1000, 600);

        return {
            raiz,
            cabe,
            ir: (ms) => animaciones.forEach(a => { a.currentTime = ms; })
        };
    }

    window.PiezaAnimada = { montar, EFECTOS };
})();
