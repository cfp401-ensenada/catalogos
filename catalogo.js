/* catalogo.js: trae del Worker los productos del catálogo y arma las tarjetas.
 *
 * Va en el <head> de index.html, con la dirección del catálogo y el WhatsApp, y es
 * el compartido del CFP (así cada mejora les llega a todos los catálogos solos):
 *
 *     <script src="https://cfp401-ensenada.github.io/catalogos/catalogo.js" data-catalogo="dulces-de-la-isla" data-numero="5492215550000"></script>
 *
 * Así, lo que se cambia en el editor aparece solo, sin volver a correr Python ni
 * subir nada. Si el catálogo todavía no tiene productos cargados en el editor, o
 * no hay internet, queda la página tal como la armó Python.
 *
 * Sin "flash" de la página vieja (28/11): desde el <head>, tapa la página hasta
 * tener los datos (como mucho 3 segundos), y guarda lo último que trajo en el
 * navegador (localStorage): desde la segunda visita se pinta al instante con eso y
 * después se pone al día en silencio. Al final del <body> (como estaba antes)
 * también anda, solo que sin tapar.
 *
 * Arma las tarjetas igual que tarjeta() de Python, con las mismas clases, así
 * estilos.css les queda bien a las dos. El texto va siempre con textContent:
 * nunca se interpreta como HTML, escriban lo que escriban en el editor.
 *
 * Este archivo es el mismo en el proyecto de la clase y en el repo de los
 * catálogos del CFP. Si cambia, se copia a los dos.
 */
(function () {
    var WORKER = 'https://catalogos.maxinunez434.workers.dev';
    // Para probar con el Worker local (wrangler dev): solo desde localhost, y a propósito.
    // Se activa una vez con ?worker=http://127.0.0.1:8787 en la dirección, y ?worker=no lo apaga.
    try {
        if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
            var pedido = new URLSearchParams(location.search).get('worker');
            if (pedido === 'no') localStorage.removeItem('catalogos:worker');
            else if (pedido) localStorage.setItem('catalogos:worker', pedido);
            if (localStorage.getItem('catalogos:worker')) WORKER = localStorage.getItem('catalogos:worker');
        }
    } catch (e) { /* sin almacenamiento: el Worker de siempre */ }

    function precio(texto) {
        var numero = String(texto || '').replace(/\D/g, '');
        if (!numero) return '';
        return '$' + Number(numero).toLocaleString('es-AR');
    }

    function linkWhatsapp(numero, nombre) {
        return 'https://wa.me/' + numero + '?text=' + encodeURIComponent('Hola, quiero consultar por: ' + nombre);
    }

    /* Una foto del editor ("w:...") vive en el Worker; una dirección completa (el fondo con que se
       armó la página), donde dice; cualquier otra, en la carpeta fotos/. */
    var fondoPagina = ''; // la foto de fondo con que se armó la página, si tiene ("pagina" en el editor)
    function fotoSrc(foto) {
        if (!foto) return '';
        if (foto === 'pagina') return fondoPagina;
        if (foto.indexOf('w:') === 0) return WORKER + '/foto/' + foto.slice(2);
        if (/^https?:\/\//.test(foto)) return foto;
        return 'fotos/' + foto;
    }

    /* El tamaño de la foto, en % del marco. Con zoom 1 lo cubre justo (le sobra para un lado), con más
     * se acerca y con menos se aleja, hasta verse entera con el color del marco alrededor.
     * foto y marco son ancho / alto. */
    function tamanoEncuadre(foto, marco, zoom) {
        var cubre = foto >= marco ? { ancho: 100 * foto / marco, alto: 100 } : { ancho: 100, alto: 100 * marco / foto };
        return { ancho: cubre.ancho * zoom, alto: cubre.alto * zoom };
    }

    /* El encuadre que se eligió en el editor: qué parte de la foto se ve (x, y) y de qué tamaño (zoom).
     * Si la foto sobra, x e y dicen qué parte se ve; si no llega a llenar el marco, dónde va.
     * Es el mismo en el editor y en el catálogo, así se ve igual en los dos. Hace falta la forma de la
     * foto, así que se acomoda de nuevo cuando termina de cargar. */
    function aplicarEncuadre(img, encuadre) {
        img.encuadre = encuadre || { x: 50, y: 50, zoom: 1 };
        if (!img.esperaCarga) {
            img.esperaCarga = true;
            img.addEventListener('load', function () { ubicar(img); });
        }
        ubicar(img);
    }

    function ubicar(img) {
        var e = img.encuadre;
        var s = img.style;
        var marco = img.parentElement;
        if (!img.naturalWidth || !img.naturalHeight || !marco) {
            // Mientras carga: que llene el marco
            s.position = ''; s.left = ''; s.top = ''; s.maxWidth = ''; s.transform = '';
            s.width = '100%'; s.height = '100%'; s.objectFit = 'cover';
            s.objectPosition = e.x + '% ' + e.y + '%';
            return;
        }
        var deMarco = marco.clientWidth && marco.clientHeight ? marco.clientWidth / marco.clientHeight : 1;
        var t = tamanoEncuadre(img.naturalWidth / img.naturalHeight, deMarco, e.zoom);
        if (getComputedStyle(marco).position === 'static') marco.style.position = 'relative';
        s.position = 'absolute'; s.maxWidth = 'none'; s.objectFit = 'cover'; s.transform = '';
        s.width = t.ancho + '%';
        s.height = t.alto + '%';
        s.left = (100 - t.ancho) * e.x / 100 + '%';
        s.top = (100 - t.alto) * e.y / 100 + '%';
    }

    /* La foto de fondo, con la misma cuenta: el marco es la pantalla. Se mide la foto y se agrega una
     * regla que pisa el "cover" de estilos.css (así anda también con un estilos.css viejo). */
    function encuadrarFondo(src, e) {
        var medida = new Image();
        medida.onload = function () {
            var forma = (medida.naturalWidth / medida.naturalHeight).toFixed(4);
            var estilo = document.getElementById('catalogo-fondo');
            if (!estilo) {
                estilo = document.createElement('style');
                estilo.id = 'catalogo-fondo';
                document.head.appendChild(estilo);
            }
            estilo.textContent = 'body::after { background-size: calc(max(100%, 100vh * ' + forma + ') * ' +
                (Number(e.zoom) || 1) + ') auto; transform: none; }';
        };
        medida.src = src;
    }

    function elemento(etiqueta, clase, texto) {
        var e = document.createElement(etiqueta);
        if (clase) e.className = clase;
        if (texto) e.textContent = texto;
        return e;
    }

    function tarjeta(producto, numero) {
        var art = elemento('article', 'producto');
        var src = fotoSrc(producto.foto);
        if (src) {
            // La foto va adentro del círculo, para poder moverla y acercarla sin que se salga
            var circulo = elemento('div', 'producto__foto');
            var img = elemento('img', '');
            img.src = src;
            img.alt = producto.nombre;
            img.loading = 'lazy';
            circulo.appendChild(img);
            aplicarEncuadre(img, producto.encuadre);
            art.appendChild(circulo);
        } else {
            art.appendChild(elemento('div', 'producto__foto', producto.emoji || '🛍️'));
        }
        art.appendChild(elemento('h2', '', producto.nombre));
        if (producto.descripcion) art.appendChild(elemento('p', 'descripcion', producto.descripcion));
        if (producto.detalles && producto.detalles.length) {
            var ul = elemento('ul', 'detalles');
            producto.detalles.forEach(function (d) {
                var li = document.createElement('li');
                li.appendChild(elemento('strong', '', d[0] + ':'));
                li.appendChild(document.createTextNode(' ' + d[1]));
                ul.appendChild(li);
            });
            art.appendChild(ul);
        }
        var p = precio(producto.precio);
        if (p) art.appendChild(elemento('p', 'precio', p));
        if (numero) {
            var a = elemento('a', 'consultar', 'Consultar por WhatsApp');
            a.href = linkWhatsapp(numero, producto.nombre);
            a.target = '_blank';
            art.appendChild(a);
        }
        return art;
    }

    /* Cómo se ve, si se eligió en el editor: los colores y la foto de fondo (con su encuadre) pisan las variables de
     * estilos.css, y el nombre y el WhatsApp, los que puso Python. Sin aspecto, no cambia nada. */
    function aplicarAspecto(a) {
        if (!a) return;
        var raiz = document.documentElement.style;
        var src = fotoSrc(a.imagen);
        var e = (src && a.encuadre) || { x: 50, y: 50, zoom: 1 };
        var variables = {
            '--fondo': a.fondo, '--texto': a.texto, '--acento': a.acento, '--marca': a.marca,
            '--sobre-acento': a.sobreAcento, '--linea': a.acento,
            '--imagen-de-fondo': src ? 'url("' + src + '")' : 'none',
            '--velo': src ? String(a.velo) : '0',
            // El encuadre de la foto de fondo, el mismo que el de las fotos de los productos
            '--fondo-x': e.x + '%', '--fondo-y': e.y + '%', '--fondo-zoom': String(e.zoom),
        };
        Object.keys(variables).forEach(function (k) { if (variables[k]) raiz.setProperty(k, variables[k]); });
        if (src) encuadrarFondo(src, e);
        if (a.nombre) {
            var h1 = document.querySelector('.encabezado h1');
            if (h1) h1.textContent = a.nombre;
            document.title = a.nombre;
        }
        if (a.numero) {
            document.querySelectorAll('.contacto a.consultar').forEach(function (enlace) {
                if (enlace.href.indexOf('wa.me/') >= 0) enlace.href = 'https://wa.me/' + a.numero;
            });
        }
        aplicarDiseno(a);
    }

    /* ---------- El diseño: letras, botones, productos y adornos (lo eligen en "Cómo se ve") ----------
     * Las reglas viajan acá adentro (no en estilos.css): así andan igual en las páginas de la
     * organización y en las de los alumnos, que tienen su propio estilos.css. */
    var DISENOS = {
        letras: {
            elegante: { nombre: 'Elegante', marca: '"Great Vibes", cursive', texto: '"Montserrat", system-ui, sans-serif', peso: 400, fuentes: 'family=Great+Vibes&family=Montserrat:wght@400;600;700' },
            moderna: { nombre: 'Moderna', marca: '"Poppins", system-ui, sans-serif', texto: '"Poppins", system-ui, sans-serif', peso: 800, fuentes: 'family=Poppins:wght@400;600;800' },
            artesanal: { nombre: 'Artesanal', marca: '"Caveat", cursive', texto: '"Nunito", system-ui, sans-serif', peso: 700, fuentes: 'family=Caveat:wght@700&family=Nunito:wght@400;600;700' },
            divertida: { nombre: 'Divertida', marca: '"Fredoka", system-ui, sans-serif', texto: '"Nunito", system-ui, sans-serif', peso: 600, fuentes: 'family=Fredoka:wght@600&family=Nunito:wght@400;600;700' },
            clasica: { nombre: 'Clásica', marca: '"Playfair Display", Georgia, serif', texto: '"Lora", Georgia, serif', peso: 700, fuentes: 'family=Playfair+Display:wght@700&family=Lora:wght@400;600;700' },
        },
        botones: { pildora: 'Píldora con borde', relleno: 'Píldora llena', redondeado: 'Redondeados', recto: 'Rectos' },
        tarjetas: { clasica: 'Foto redonda', sombra: 'Tarjeta con sombra', borde: 'Tarjeta con borde', plana: 'Foto cuadrada' },
    };
    var REGLAS_DISENO = [
        // Letras: el título no es cursiva en todas, así que va un poco más chico y con su peso
        'html[data-letras]:not([data-letras="elegante"]) .encabezado h1 { font-weight: var(--peso-marca); font-size: clamp(2.4rem, 10vw, 4.4rem); }',
        'html[data-letras]:not([data-letras="elegante"]) .contacto h2 { font-weight: var(--peso-marca); font-size: clamp(2rem, 8vw, 3.2rem); }',
        'html[data-letras="artesanal"] .encabezado h1 { font-size: clamp(3rem, 12vw, 5rem); }',
        // Botones
        'html[data-botones="relleno"] .consultar, html[data-botones="redondeado"] .consultar { background: var(--acento); color: var(--sobre-acento); }',
        'html[data-botones="redondeado"] .consultar, html[data-botones="redondeado"] .precio { border-radius: 12px; }',
        'html[data-botones="recto"] .consultar, html[data-botones="recto"] .precio { border-radius: 0; text-transform: uppercase; letter-spacing: 0.08em; font-size: 0.95rem; }',
        // Productos
        'html[data-tarjetas="sombra"] .catalogo .producto { padding: 1.5rem; border-radius: 22px; background: color-mix(in srgb, var(--fondo) 85%, #fff); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.2); }',
        'html[data-tarjetas="borde"] .catalogo .producto { padding: 1.5rem; border: 2px solid var(--linea); border-radius: 22px; }',
        'html[data-tarjetas="sombra"] .producto__foto { border-radius: 18px; }',
        'html[data-tarjetas="borde"] .producto__foto { border-radius: 14px; }',
        'html[data-tarjetas="plana"] .producto__foto { border-radius: 4px; }',
        // Sin las ramas de las esquinas
        'html[data-adornos="no"] .encabezado::before, html[data-adornos="no"] .encabezado::after, html[data-adornos="no"] .catalogo::before, ' +
            'html[data-adornos="no"] .catalogo::after, html[data-adornos="no"] .contacto::before, html[data-adornos="no"] .contacto::after { display: none; }',
    ].join('\n');

    function aplicarDiseno(a) {
        var html = document.documentElement;
        var letras = DISENOS.letras[a.letras];
        if (!document.getElementById('catalogo-diseno')) {
            var estilo = document.createElement('style');
            estilo.id = 'catalogo-diseno';
            estilo.textContent = REGLAS_DISENO;
            document.head.appendChild(estilo);
        }
        if (letras) {
            html.dataset.letras = a.letras;
            if (a.letras !== 'elegante') cargarFuentes(letras.fuentes);
            html.style.setProperty('--letra-marca', letras.marca);
            html.style.setProperty('--letra', letras.texto);
            html.style.setProperty('--peso-marca', String(letras.peso));
        }
        if (DISENOS.botones[a.botones]) html.dataset.botones = a.botones;
        if (DISENOS.tarjetas[a.tarjetas]) html.dataset.tarjetas = a.tarjetas;
        if (a.adornos === false) html.dataset.adornos = 'no';
        else delete html.dataset.adornos;
    }

    function cargarFuentes(familias) {
        var href = 'https://fonts.googleapis.com/css2?' + familias + '&display=swap';
        if (document.querySelector('link[href="' + href + '"]')) return;
        var link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        document.head.appendChild(link);
    }

    function pintar(main, productos, numero) {
        main.replaceChildren.apply(main, productos.map(function (p) { return tarjeta(p, numero); }));
    }

    window.Catalogo = {
        WORKER: WORKER, precio: precio, fotoSrc: fotoSrc, aplicarEncuadre: aplicarEncuadre, tamanoEncuadre: tamanoEncuadre,
        aplicarAspecto: aplicarAspecto, tarjeta: tarjeta, pintar: pintar, DISENOS: DISENOS, cargarFuentes: cargarFuentes,
    };

    // document.currentScript solo existe mientras el script corre por primera vez: se lee ya
    var script = document.currentScript;
    var slug = script && script.dataset.catalogo;
    if (!slug) return;
    var numeroPagina = script.dataset.numero || '';
    var GUARDADO = 'catalogo:' + slug;

    /* ---------- Sin flash de la página vieja ----------
     * Si este script está en el <head>, la página todavía no se dibujó: se tapa (visibility, así
     * no se mueve nada) hasta que esté con los datos del editor. Si en 3 segundos no llegan (sin
     * internet, el Worker caído), se destapa igual y queda como la armó Python. */
    var raiz = document.documentElement;
    var tapada = false;
    function destapar() {
        if (!tapada) return;
        tapada = false;
        raiz.classList.remove('catalogo-espera');
    }
    if (document.readyState === 'loading' && !document.querySelector('main.catalogo')) {
        tapada = true;
        raiz.classList.add('catalogo-espera');
        var tapa = document.createElement('style');
        tapa.textContent = 'html.catalogo-espera body { visibility: hidden; }';
        document.head.appendChild(tapa);
        setTimeout(destapar, 3000);
    }

    function leerGuardado() {
        try { return JSON.parse(localStorage.getItem(GUARDADO) || 'null'); } catch (e) { return null; }
    }
    function guardar(datos) {
        try { localStorage.setItem(GUARDADO, JSON.stringify(datos)); } catch (e) { /* sin lugar o sin permiso: sigue igual */ }
    }

    function arrancar() {
        /* La foto de fondo propia de la página (url("fondo.jpg") en su <style>) el navegador la busca
           al lado de estilos.css, que está en la carpeta de arriba, y no la encuentra. Se pasa a la
           dirección completa, la de la carpeta de la página. */
        var fondoPropio = /^url\(\s*["']?([^"')]+)["']?\s*\)$/.exec(getComputedStyle(raiz).getPropertyValue('--imagen-de-fondo').trim());
        if (fondoPropio) {
            fondoPagina = new URL(fondoPropio[1], document.baseURI).href;
            raiz.style.setProperty('--imagen-de-fondo', 'url("' + fondoPagina + '")');
        }

        var main = document.querySelector('main.catalogo');
        if (!main) return destapar();

        /* Una página sin productos propios (la de un emprendimiento) dice "Cargando…" mientras espera. */
        function sinProductos(texto) {
            if (main.classList.contains('catalogo--cargando')) main.replaceChildren(elemento('p', 'descripcion', texto));
        }

        function mostrar(datos) {
            var numero = numeroPagina;
            if (datos && datos.aspecto) {
                aplicarAspecto(datos.aspecto);
                if (datos.aspecto.numero) numero = datos.aspecto.numero;
            }
            if (datos && datos.productos && datos.productos.length) {
                pintar(main, datos.productos, numero);
                return true;
            }
            return false;
        }

        // 1 · Lo último que se vio en este navegador, al instante
        var anterior = leerGuardado();
        var yaPintado = mostrar(anterior);
        if (yaPintado) destapar();

        // 2 · Lo de ahora, del Worker: si cambió algo, se vuelve a pintar
        fetch(WORKER + '/catalogo/' + encodeURIComponent(slug))
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (datos) {
                if (!datos) {
                    if (!yaPintado) sinProductos('Muy pronto, los productos.');
                    return;
                }
                var nuevo = JSON.stringify(datos);
                if (!anterior || nuevo !== JSON.stringify(anterior)) {
                    if (!mostrar(datos) && !yaPintado) sinProductos('Muy pronto, los productos.');
                    guardar(datos);
                }
            })
            .catch(function () { if (!yaPintado) sinProductos('No se pudieron cargar los productos. Probá de nuevo en un rato.'); })
            .then(destapar);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar);
    else arrancar();
})();
