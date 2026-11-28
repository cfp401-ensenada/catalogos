/* El editor de los catálogos: entrar con el código, cambiar productos y guardar.
 *
 * Los cambios quedan en esta página hasta tocar "Guardar cambios": ahí se manda la
 * lista entera al Worker, que la limpia y la guarda. Las fotos se achican acá,
 * antes de subirlas, para que el catálogo abra rápido con datos móviles.
 *
 * Es un módulo para poder usar colores.js, el mismo que usa el panel del curso.
 */
import { DE_LA_CLASE, PALETAS, coloresLegibles, paletaDeFoto } from './colores.js';

(function () {
    var WORKER = window.Catalogo.WORKER;
    var LS_CODIGO = 'catalogos:codigo';
    var $ = function (id) { return document.getElementById(id); };

    var codigo = '';
    var catalogo = null;
    var productos = [];
    var sinGuardar = false;
    var editando = -1;
    var fotoFicha = '';
    var CENTRO = { x: 50, y: 50, zoom: 1 };
    var encuadreFicha = CENTRO;
    var aspecto = null; // cómo se ve: null es el diseño con el que se armó
    var guardado = { productos: [], aspecto: null }; // lo último guardado: lo que muestra la página
    var dePagina = null; // ese diseño, leído de la página publicada (colores y foto de fondo)

    function guardarLocal(clave, valor) {
        try {
            if (valor) localStorage.setItem(clave, valor);
            else localStorage.removeItem(clave);
        } catch (e) { /* sin almacenamiento: se vuelve a escribir el código */ }
    }
    function leerLocal(clave) {
        try { return localStorage.getItem(clave) || ''; } catch (e) { return ''; }
    }

    function formatoCodigo(texto) {
        var c = String(texto).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        return c.length > 4 ? c.slice(0, 4) + '-' + c.slice(4) : c;
    }

    /* Igual que en el Worker: "Táza " y "TAZA" son el mismo producto. */
    function claveDe(nombre) {
        return String(nombre || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
            .toUpperCase().replace(/\s+/g, ' ').trim();
    }

    function pedir(ruta, opciones) {
        return fetch(WORKER + ruta, opciones).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (datos) {
                if (!r.ok) throw new Error(datos.error || 'No se pudo conectar. Probá de nuevo en un rato.');
                return datos;
            });
        });
    }

    /* ---------- Entrar ---------- */
    $('codigo').addEventListener('input', function (e) {
        e.target.value = formatoCodigo(e.target.value);
    });

    function entrar(c, silencioso) {
        $('error-entrar').textContent = '';
        return pedir('/entrar', { method: 'POST', body: JSON.stringify({ codigo: c }) })
            .then(function (cat) {
                codigo = c;
                catalogo = cat;
                productos = cat.productos.map(function (p) { return JSON.parse(JSON.stringify(p)); });
                aspecto = cat.aspecto || null;
                guardado = { productos: cat.productos, aspecto: cat.aspecto || null };
                if ($('recordar').checked) guardarLocal(LS_CODIGO, c);
                mostrarEditor();
            })
            .catch(function (error) {
                if (silencioso) guardarLocal(LS_CODIGO, '');
                else $('error-entrar').textContent = error.message;
            });
    }

    $('form-entrar').addEventListener('submit', function (e) {
        e.preventDefault();
        entrar(formatoCodigo($('codigo').value), false);
    });

    $('salir').addEventListener('click', function () {
        if (sinGuardar && !window.confirm('Hay cambios sin guardar. ¿Salir igual?')) return;
        guardarLocal(LS_CODIGO, '');
        location.reload();
    });

    function mostrarEditor() {
        $('entrar').hidden = true;
        $('editor').hidden = false;
        $('barra').hidden = false;
        $('nombre-cat').textContent = catalogo.nombre;
        document.title = catalogo.nombre + ' · Editar';
        if (catalogo.enlace) $('ver').href = catalogo.enlace;
        else $('ver').hidden = true;
        marcar(false);
        pintarLista();
        revisarConexion();
    }

    /* ¿La página publicada le pregunta al editor? Se mira su HTML: GitHub Pages deja leerlo desde
     * otro sitio. Si dice data-catalogo con otra dirección, o vacía, lo que se guarda acá no se ve
     * allá. Si la página no se encuentra (todavía no la subió, o el link es otro), no se avisa nada. */
    /* Los colores y la foto de fondo con que se armó la página (los :root de su <style>). Así
     * "Cómo se ve" arranca mostrando la página como está, no el diseño de la clase. */
    function disenoDePagina(html, enlace) {
        function variable(nombre) {
            var m = new RegExp('--' + nombre + ':\\s*([^;]+);').exec(html);
            return m ? m[1].trim() : '';
        }
        function color(nombre) {
            var v = variable(nombre);
            return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '';
        }
        var d = { fondo: color('fondo'), texto: color('texto'), acento: color('acento') };
        var foto = /^url\(\s*["']?([^"')]+)["']?\s*\)$/.exec(variable('imagen-de-fondo'));
        // La foto propia solo se puede conservar con el catalogo.js compartido (el que entiende
        // "pagina"); el de un alumno puede ser una copia vieja
        var js = /<script[^>]*src\s*=\s*["']([^"']*catalogo\.js)["']/i.exec(html);
        var compartido = false;
        try { compartido = Boolean(js) && new URL(js[1], enlace).href === NUEVO_URL; } catch (e) { /* sin script */ }
        if (foto && compartido) {
            try {
                d.imagen = new URL(foto[1], enlace).href;
                d.velo = Number(variable('velo')) || 0;
            } catch (e) { /* una dirección rara: sin foto */ }
        }
        return d.fondo || d.texto || d.acento || d.imagen ? d : null;
    }

    function revisarConexion() {
        $('aviso-conexion').hidden = true;
        dePagina = null;
        $('aviso-slug').textContent = catalogo.slug || '';
        if (!catalogo.enlace || !catalogo.slug) return;
        fetch(catalogo.enlace, { cache: 'no-store' })
            .then(function (r) { return r.ok ? r.text() : ''; })
            .then(function (html) {
                var dicho = /data-catalogo\s*=\s*["']([^"']*)["']/.exec(html);
                if (!html) return;
                dePagina = disenoDePagina(html, catalogo.enlace);
                $('aviso-conexion').hidden = Boolean(dicho && dicho[1] === catalogo.slug);
            })
            .catch(function () { /* sin la página no se puede saber: no se avisa */ });
    }

    /* ---------- Modo desarrollador ----------
     * Lee el index.html publicado de la página del alumno y mira su <script> de catalogo.js.
     * Desde el 28/11 todos usan el compartido del CFP, en el <head>: así cada mejora les llega sola
     * y la página no muestra un momento la versión vieja (la que armó Python) antes de los datos
     * del editor. Si la página todavía usa su propia copia, o lo tiene al final del <body>, se le
     * arma el index.html nuevo (el mismo, con esa línea cambiada) para pegarlo en GitHub una vez.
     * GitHub Pages deja leer sus archivos desde otro sitio, y ?v= evita una copia guardada. */
    var NUEVO_URL = new URL('../catalogo.js', location.href).href;
    var codigoNuevo = '';      // lo que se copia: el index.html nuevo
    var archivoDev = 'index.html';

    var SCRIPT_CATALOGO = /[ \t]*<script\b[^>]*\ssrc\s*=\s*["']([^"']*catalogo\.js[^"']*)["'][^>]*>\s*<\/script>[ \t]*\r?\n?/i;
    function atributo(etiqueta, nombre) {
        var m = new RegExp('\\s' + nombre + '\\s*=\\s*["\']([^"\']*)["\']', 'i').exec(etiqueta);
        return m ? m[1] : '';
    }
    /* El index.html de siempre, con el <script> de catalogo.js en el <head> y apuntando al compartido.
     * Todo lo demás (los productos que armó Python, los colores, el título) queda igual. */
    function indexNuevo(html) {
        var viejo = SCRIPT_CATALOGO.exec(html);
        var slug = (viejo && atributo(viejo[0], 'data-catalogo')) || catalogo.slug || '';
        var numero = (viejo && atributo(viejo[0], 'data-numero')) || '';
        var linea = '    <script src="' + NUEVO_URL + '" data-catalogo="' + slug + '"' +
            (numero ? ' data-numero="' + numero + '"' : '') + '></script>\n';
        var sin = viejo ? html.replace(SCRIPT_CATALOGO, '') : html;
        if (!/<\/head>/i.test(sin)) return '';
        return conDatosDeHoy(sin.replace(/<\/head>/i, linea + '</head>'), numero);
    }

    /* El nombre y los productos que tiene hoy el editor, escritos en el HTML (en vez de los de ejemplo
     * con que lo armó Python): es lo que muestran la vista previa del link en WhatsApp e Instagram (el
     * <title>) y la página si el editor no contesta. Mismas clases que tarjeta() de catalogo.js. */
    function escaparHtml(t) {
        return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function tarjetaHtml(p, numero) {
        var C = window.Catalogo;
        var src = p.foto && p.foto !== 'pagina' ? C.fotoSrc(p.foto) : '';
        var e = p.encuadre || { x: 50, y: 50 };
        var r = ['<article class="producto">'];
        if (src) {
            // alt vacío: el nombre ya está abajo, y si la foto no carga (sin el editor) no aparece el texto enorme en el círculo
            r.push('    <div class="producto__foto"><img src="' + escaparHtml(src) + '" alt="" loading="lazy"' +
                ' style="width: 100%; height: 100%; object-fit: cover; object-position: ' + Number(e.x) + '% ' + Number(e.y) + '%;"></div>');
        } else {
            r.push('    <div class="producto__foto">' + escaparHtml(p.emoji || '🛍️') + '</div>');
        }
        r.push('    <h2>' + escaparHtml(p.nombre) + '</h2>');
        if (p.descripcion) r.push('    <p class="descripcion">' + escaparHtml(p.descripcion) + '</p>');
        if (p.detalles && p.detalles.length) {
            r.push('    <ul class="detalles">' + p.detalles.map(function (d) {
                return '<li><strong>' + escaparHtml(d[0]) + ':</strong> ' + escaparHtml(d[1]) + '</li>';
            }).join('') + '</ul>');
        }
        var precio = C.precio(p.precio);
        if (precio) r.push('    <p class="precio">' + escaparHtml(precio) + '</p>');
        if (numero) {
            r.push('    <a class="consultar" href="https://wa.me/' + escaparHtml(numero) + '?text=' +
                encodeURIComponent('Hola, quiero consultar por: ' + p.nombre) + '" target="_blank">Consultar por WhatsApp</a>');
        }
        r.push('</article>');
        return r.join('\n');
    }
    function conDatosDeHoy(html, numeroPagina) {
        var a = guardado.aspecto || {};
        var nombre = a.nombre || (catalogo && catalogo.nombre) || '';
        var numero = a.numero || numeroPagina;
        if (nombre) {
            html = html.replace(/<title>[\s\S]*?<\/title>/i, '<title>' + escaparHtml(nombre) + '</title>');
            html = html.replace(/(<header\b[^>]*class="[^"]*encabezado[^"]*"[^>]*>\s*<h1\b[^>]*>)[\s\S]*?(<\/h1>)/i, '$1' + escaparHtml(nombre) + '$2');
        }
        var lista = guardado.productos || [];
        if (lista.length) {
            var tarjetas = lista.map(function (p) { return tarjetaHtml(p, numero); }).join('\n\n');
            html = html.replace(/<main\b([^>]*)class="([^"]*\bcatalogo\b[^"]*)"([^>]*)>[\s\S]*?<\/main>/i, function (todo, antes, clases, despues) {
                // con productos escritos ya no está "cargando"
                return '<main' + antes + 'class="' + clases.replace(/\s*catalogo--cargando/, '') + '"' + despues + '>\n' + tarjetas + '\n</main>';
            });
        }
        return html;
    }
    /* ¿Ya está como tiene que estar? El compartido, y adentro del <head> */
    function estaAlDia(html, pagina) {
        var m = SCRIPT_CATALOGO.exec(html);
        if (!m) return false;
        var cierreHead = html.search(/<\/head>/i);
        var src;
        try { src = new URL(m[1], pagina); src.search = ''; src = src.href; } catch (e) { return false; }
        return src === NUEVO_URL && cierreHead > 0 && m.index < cierreHead;
    }

    function igualar(texto) {
        return String(texto).replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
    }

    function sinCache(url) {
        var u = new URL(url);
        u.searchParams.set('v', Date.now());
        return u.href;
    }

    /* Colores como en GitHub: comentarios, textos, números y palabras de JavaScript. Todo va con
     * textContent, así el código se ve tal cual y nunca se interpreta como HTML. */
    var PIEZAS = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")|\b(var|let|const|function|return|if|else|for|while|new|typeof|try|catch|throw|null|true|false|this|in|of)\b|\b(\d+(?:\.\d+)?)\b/g;

    function pintarCodigo(texto) {
        var pre = $('d-codigo');
        pre.replaceChildren();
        var linea = document.createElement('span');
        linea.className = 'l';
        function agregar(trozo, clase) {
            trozo.split('\n').forEach(function (parte, i) {
                if (i > 0) {
                    pre.appendChild(linea);
                    linea = document.createElement('span');
                    linea.className = 'l';
                }
                if (!parte) return;
                if (!clase) return linea.appendChild(document.createTextNode(parte));
                var s = document.createElement('span');
                s.className = clase;
                s.textContent = parte;
                linea.appendChild(s);
            });
        }
        var desde = 0;
        texto.replace(PIEZAS, function (todo, comentario, cadena, clave, numero, donde) {
            agregar(texto.slice(desde, donde), '');
            agregar(todo, comentario ? 'c' : cadena ? 's' : clave ? 'k' : 'n');
            desde = donde + todo.length;
            return todo;
        });
        agregar(texto.slice(desde), '');
        pre.appendChild(linea);
        $('d-lineas').textContent = archivoDev + ' · ' + texto.split('\n').length + ' líneas';
    }

    /* De un link de GitHub Pages al archivo en GitHub, para editarlo ahí.
     * El link solo no alcanza: https://ana.github.io/tienda/ puede ser el repo "tienda" o la
     * carpeta "tienda" del repo "ana.github.io", y la rama puede ser main, master o gh-pages.
     * Eso se le pregunta a la API pública de GitHub (sin clave), una vez por repo. */
    var repos = {};
    function infoRepo(cuenta, nombre) {
        var clave = (cuenta + '/' + nombre).toLowerCase();
        if (!repos[clave]) {
            var api = 'https://api.github.com/repos/' + cuenta + '/' + nombre;
            repos[clave] = fetch(api)
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (info) {
                    if (!info) return null;
                    // Si tiene rama gh-pages, se publica desde ahí; si no, desde la principal
                    return fetch(api + '/branches/gh-pages')
                        .then(function (r) { return { url: info.html_url, rama: r.ok ? 'gh-pages' : info.default_branch }; })
                        .catch(function () { return { url: info.html_url, rama: info.default_branch }; });
                })
                .catch(function () { return null; });
        }
        return repos[clave];
    }
    /* https://usuario.github.io/repo/carpeta/catalogo.js → { url del repo, rama, ruta adentro } */
    function ubicarEnGithub(link) {
        var u;
        try { u = new URL(link); } catch (e) { return Promise.resolve(null); }
        var partes = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
        var cuenta = /^([^.]+)\.github\.io$/i.exec(u.hostname);
        if (!cuenta) return Promise.resolve(null);   // un dominio propio: no hay forma de saber el repo
        var usuario = cuenta[1].toLowerCase();
        var deUsuario = function () {
            return infoRepo(usuario, usuario + '.github.io').then(function (info) {
                return info && { url: info.url, rama: info.rama, ruta: partes };
            });
        };
        if (!partes.length || partes[0].indexOf('.') >= 0) return deUsuario();
        return infoRepo(usuario, partes[0]).then(function (info) {
            return info ? { url: info.url, rama: info.rama, ruta: partes.slice(1) } : deUsuario();
        });
    }
    /* El link para editar ese archivo en GitHub (y el del repo, para la ayuda) */
    function editarEnGithub(urlArchivo) {
        return ubicarEnGithub(urlArchivo).then(function (g) {
            if (!g || !g.ruta.length) return null;
            return { editar: g.url + '/edit/' + g.rama + '/' + g.ruta.map(encodeURIComponent).join('/'), repo: g.url };
        });
    }
    /* La página del catálogo: la guardada, o la carpeta en la organización si no tiene otra */
    function paginaDelCatalogo() {
        var pegada = '';
        try { pegada = localStorage.getItem('catalogos:pagina:' + catalogo.slug) || ''; } catch (e) { /* sin almacenamiento */ }
        return pegada || catalogo.enlace || (catalogo.slug ? 'https://cfp401-ensenada.github.io/catalogos/' + catalogo.slug + '/' : '');
    }
    /* Sin preguntarle nada a GitHub: el usuario y el repo salen del link (https://ana.github.io/tienda/
     * → github.com/ana/tienda) y la rama casi siempre es main. Sirve cuando la API de GitHub no contesta
     * (deja 60 consultas por hora sin cuenta, y en un aula con la misma conexión se terminan rápido). */
    function adivinarGithub(pagina) {
        var u;
        try { u = new URL(pagina); } catch (e) { return null; }
        var cuenta = /^([^.]+)\.github\.io$/i.exec(u.hostname);
        if (!cuenta) return null;
        var usuario = cuenta[1];
        var partes = u.pathname.split('/').filter(Boolean);
        var repo = partes.length && partes[0].indexOf('.') < 0 ? partes[0] : usuario + '.github.io';
        var url = 'https://github.com/' + usuario + '/' + repo;
        return { editar: url + '/edit/main/index.html', repo: url, cuenta: 'https://github.com/' + usuario + '?tab=repositories' };
    }
    /* "Ir a mi GitHub": a la lista de repositorios de su cuenta (o a GitHub, que al entrar los muestra) */
    function mostrarCuenta(pagina) {
        var deLaOrganizacion = /^https:\/\/cfp401-ensenada\.github\.io\//i.test(pagina || '') && !catalogo.enlace;
        var g = deLaOrganizacion ? null : adivinarGithub(pagina || '');
        $('d-cuenta').href = g ? g.cuenta : 'https://github.com/';
        $('d-cuenta').hidden = false;
    }
    function mostrarGithub(github) {
        // Si ya se sabe que está al día, no hace falta ir a GitHub
        if (!github || $('d-estado').dataset.tipo === 'ok') return;
        $('d-github').href = github.editar;
        $('d-github').hidden = false;
        $('d-ayuda').textContent = 'Si GitHub dice que no encuentra el archivo, tocá Ir a mi GitHub, entrá a tu repositorio (' +
            github.repo.replace('https://github.com/', '') + '), abrí index.html y tocá el lápiz ✏️ de arriba a la derecha.';
        $('d-ayuda').hidden = false;
    }

    function estadoDev(tipo, texto) {
        $('d-estado').dataset.tipo = tipo;
        $('d-estado').textContent = texto;
        // Los pasos, solo cuando hay un index.html nuevo para pegar
        $('d-pasos').hidden = tipo !== 'viejo';
        // Si ya está al día, no hace falta ir a GitHub
        if (tipo === 'ok') $('d-github').hidden = $('d-ayuda').hidden = true;
    }

    function revisarVersion() {
        estadoDev('espera', 'Mirando cómo está tu página…');
        $('d-github').hidden = true;
        $('d-ayuda').hidden = true;
        $('d-otra').hidden = true;
        $('d-copiar').disabled = true;
        $('d-copiar').textContent = '📋 Copiar todo';
        // Sin el código de la revisión anterior (si ya está al día, no queda nada para copiar)
        $('d-codigo').replaceChildren();
        $('d-lineas').textContent = '';
        codigoNuevo = '';
        var pagina = paginaDelCatalogo();
        mostrarCuenta(pagina);
        // El botón de GitHub sale del link de la página: va a su index.html. Primero el adivinado (al
        // instante y aunque la API no conteste); si la API contesta, el exacto (otra rama, otra carpeta)
        var adivinado = adivinarGithub(pagina);
        var github = pagina
            ? editarEnGithub(new URL('index.html', pagina).href).then(function (g) { return g || adivinado; }, function () { return adivinado; })
            : Promise.resolve(null);
        if (!pagina) {
            $('d-otra').hidden = false;
            return estadoDev('duda', 'Tu catálogo todavía no tiene guardada la dirección de su página. Pegala abajo y tocá Revisar.');
        }
        fetch(sinCache(pagina), { cache: 'no-store' })
            .then(function (r) { if (!r.ok) throw new Error('sin-pagina'); return r.text(); })
            .then(function (html) {
                if (estaAlDia(html, pagina)) throw new Error('al-dia');
                var nuevo = indexNuevo(html);
                if (!nuevo) throw new Error('raro');
                codigoNuevo = nuevo;
                pintarCodigo(nuevo.replace(/\r\n?/g, '\n').replace(/\n$/, ''));
                $('d-copiar').disabled = false;
                estadoDev('viejo', '⚠️ Tu página necesita un cambio, una sola vez: así ya no muestra un momento la versión vieja al abrirse, y las mejoras le llegan solas. Te armé tu index.html nuevo, con tu nombre y tus productos de hoy:');
                github.then(mostrarGithub);
            })
            .catch(function (error) {
                var por = error && error.message;
                if (por === 'al-dia') estadoDev('ok', '✅ Tu página está al día: usa el catalogo.js compartido del CFP y se actualiza sola. No tenés que hacer nada.');
                else if (por === 'raro') estadoDev('duda', 'Tu index.html tiene una forma que no esperaba (no encuentro su <head>). Mostrásela a tu profe.');
                else {
                    // Puede ser que el catálogo tenga guardada otra dirección (la de la organización): que pegue la suya
                    $('d-otra').hidden = false;
                    $('d-pagina').value = pagina;
                    estadoDev('duda', 'No pude leer tu página en ' + pagina.replace('https://', '') + '. Si tu catálogo está en otra dirección (la de tu GitHub), pegala abajo y tocá Revisar.');
                }
            });
    }

    function copiarTexto(texto) {
        if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(texto);
        return new Promise(function (listo, fallo) {
            var area = document.createElement('textarea');
            area.value = texto;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.opacity = '0';
            $('dev').appendChild(area);
            area.select();
            var bien = document.execCommand('copy');
            area.remove();
            if (bien) listo(); else fallo();
        });
    }

    $('abrir-dev').addEventListener('click', function () {
        $('dev').showModal();
        revisarVersion();
    });
    $('d-revisar').addEventListener('click', revisarVersion);
    $('d-otra').addEventListener('submit', function (e) {
        e.preventDefault();
        var link = $('d-pagina').value.trim();
        if (!/^https?:\/\//i.test(link)) link = 'https://' + link;
        if (!/\/$/.test(link) && !/\.html?$/i.test(link)) link += '/';
        try { localStorage.setItem('catalogos:pagina:' + catalogo.slug, link); } catch (err) { /* sin almacenamiento: igual se revisa */ }
        revisarVersion();
    });
    $('d-cerrar').addEventListener('click', function () { $('dev').close(); });
    $('d-copiar').addEventListener('click', function () {
        var b = $('d-copiar');
        copiarTexto(codigoNuevo).then(function () {
            b.textContent = '✅ ¡Copiado! Ahora pegalo en GitHub';
        }, function () {
            b.textContent = 'No se pudo copiar: elegí el código con el mouse y Ctrl + C';
        });
        setTimeout(function () { b.textContent = '📋 Copiar todo'; }, 4000);
    });

    /* ---------- La lista ---------- */
    function miniatura(p) {
        var caja = document.createElement('span');
        caja.className = 'mini';
        if (p.foto && p.foto.indexOf('w:') === 0) {
            var img = document.createElement('img');
            img.src = window.Catalogo.fotoSrc(p.foto);
            img.alt = '';
            caja.appendChild(img);
            window.Catalogo.aplicarEncuadre(img, p.encuadre);
        } else {
            caja.textContent = p.foto ? '📁' : (p.emoji || '🛍️');
            if (p.foto) caja.title = 'La foto ' + p.foto + ' está en la carpeta fotos/ de tu proyecto';
        }
        return caja;
    }

    function boton(texto, etiqueta, accion) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'flecha';
        b.textContent = texto;
        b.setAttribute('aria-label', etiqueta);
        b.addEventListener('click', function (e) { e.stopPropagation(); accion(); });
        return b;
    }

    function mover(i, paso) {
        var j = i + paso;
        if (j < 0 || j >= productos.length) return;
        var p = productos.splice(i, 1)[0];
        productos.splice(j, 0, p);
        marcar(true);
        pintarLista();
    }

    function pintarLista() {
        var lista = $('lista');
        lista.replaceChildren();
        $('vacio').hidden = productos.length > 0;
        productos.forEach(function (p, i) {
            var li = document.createElement('li');
            var abrir = document.createElement('button');
            abrir.type = 'button';
            abrir.className = 'fila';
            abrir.appendChild(miniatura(p));
            var textos = document.createElement('span');
            textos.className = 'fila-textos';
            var nombre = document.createElement('strong');
            nombre.textContent = p.nombre;
            var precio = document.createElement('span');
            precio.textContent = window.Catalogo.precio(p.precio) || 'Sin precio';
            textos.append(nombre, precio);
            abrir.appendChild(textos);
            abrir.addEventListener('click', function () { abrirFicha(i); });
            li.appendChild(abrir);
            li.appendChild(boton('↑', 'Subir ' + p.nombre, function () { mover(i, -1); }));
            li.appendChild(boton('↓', 'Bajar ' + p.nombre, function () { mover(i, 1); }));
            lista.appendChild(li);
        });
    }

    /* ---------- La ficha de un producto ---------- */
    function filaDato(clave, valor) {
        var fila = document.createElement('div');
        fila.className = 'dato';
        var c = document.createElement('input');
        c.placeholder = 'Material';
        c.maxLength = 30;
        c.value = clave || '';
        c.setAttribute('aria-label', 'Nombre del dato');
        var v = document.createElement('input');
        v.placeholder = 'PLA';
        v.maxLength = 120;
        v.value = valor || '';
        v.setAttribute('aria-label', 'Valor del dato');
        var x = document.createElement('button');
        x.type = 'button';
        x.className = 'flecha';
        x.textContent = '✕';
        x.setAttribute('aria-label', 'Sacar este dato');
        x.addEventListener('click', function () { fila.remove(); });
        fila.append(c, v, x);
        $('f-detalles').appendChild(fila);
    }

    function pintarFoto() {
        var vista = $('f-vista');
        vista.replaceChildren();
        var subida = fotoFicha && fotoFicha.indexOf('w:') === 0;
        if (subida) {
            var img = document.createElement('img');
            img.src = window.Catalogo.fotoSrc(fotoFicha);
            img.alt = '';
            img.draggable = false;
            vista.appendChild(img);
            window.Catalogo.aplicarEncuadre(img, encuadreFicha);
        } else {
            vista.textContent = fotoFicha ? '📁' : ($('f-emoji').value || '🛍️');
        }
        // El encuadre, solo para las fotos subidas acá: las de la carpeta fotos/ no se ven desde el editor
        vista.classList.toggle('movible', Boolean(subida));
        $('f-encuadre').hidden = !subida;
        $('f-zoom').value = encuadreFicha.zoom;
        $('f-sacar-foto').hidden = !fotoFicha;
        $('f-foto-estado').textContent = fotoFicha && fotoFicha.indexOf('w:') !== 0
            ? 'Es la de tu carpeta fotos/: ' + fotoFicha
            : '';
    }

    function abrirFicha(i) {
        editando = i;
        var p = i >= 0 ? productos[i] : { nombre: '', precio: '', descripcion: '', emoji: '', foto: '', detalles: [] };
        $('ficha-titulo').textContent = i >= 0 ? 'Cambiar producto' : 'Producto nuevo';
        $('f-nombre').value = p.nombre;
        $('f-precio').value = p.precio;
        $('f-descripcion').value = p.descripcion;
        $('f-emoji').value = p.emoji;
        fotoFicha = p.foto;
        encuadreFicha = p.encuadre ? { x: p.encuadre.x, y: p.encuadre.y, zoom: p.encuadre.zoom } : CENTRO;
        $('f-detalles').replaceChildren();
        (p.detalles || []).forEach(function (d) { filaDato(d[0], d[1]); });
        $('f-borrar').hidden = i < 0;
        $('f-borrar').textContent = 'Sacar este producto';
        delete $('f-borrar').dataset.seguro;
        $('error-ficha').textContent = '';
        pintarFoto();
        $('ficha').showModal();
        if (i < 0) $('f-nombre').focus();
    }

    $('nuevo').addEventListener('click', function () { abrirFicha(-1); });
    $('f-cancelar').addEventListener('click', function () { $('ficha').close(); });
    $('f-mas-dato').addEventListener('click', function () { filaDato('', ''); });
    $('f-emoji').addEventListener('input', pintarFoto);
    $('f-precio').addEventListener('input', function (e) { e.target.value = e.target.value.replace(/\D/g, ''); });
    $('f-sacar-foto').addEventListener('click', function () { fotoFicha = ''; encuadreFicha = CENTRO; pintarFoto(); });

    /* ---------- El encuadre: arrastrar para mover, la barra para acercar ----------
     * Lo usan la foto de cada producto y la foto de fondo: "leer" da el encuadre de ahora y
     * "poner" recibe el nuevo (ya dentro de los límites) y lo dibuja. */
    function limitarEncuadre(cambio) {
        return {
            x: Math.min(100, Math.max(0, cambio.x)),
            y: Math.min(100, Math.max(0, cambio.y)),
            zoom: Math.min(3, Math.max(0.2, cambio.zoom)),
        };
    }

    /* Cuánto se corre x (o y) por cada pixel que se arrastra: depende de cuánto le sobra o le falta a la foto
     * para llenar el marco. Si sobra, arrastrar a la derecha muestra lo que estaba a la izquierda; si falta,
     * la foto va con el dedo. Las dos cosas salen de la misma cuenta: el signo de (marco - foto). */
    function correr(desde, pixeles, marco, foto) {
        var resto = marco - foto;
        if (Math.abs(resto) < 2) return desde; // la foto justo llena ese lado: no hay a dónde moverla
        return desde + pixeles * 100 / resto;
    }

    /* medir(vista) da el tamaño de la foto en % de esa vista ({ ancho, alto }), o nada si todavía no cargó. */
    function encuadrable(vistas, barra, centrar, leer, poner, medir) {
        var arrastre = null;
        vistas.forEach(function (vista) {
            vista.addEventListener('pointerdown', function (e) {
                if (!vista.classList.contains('movible')) return;
                e.preventDefault(); // que arrastrar no seleccione texto
                arrastre = { x: e.clientX, y: e.clientY, desde: leer(), vista: vista };
                vista.setPointerCapture(e.pointerId);
            });
            vista.addEventListener('pointermove', function (e) {
                if (!arrastre || arrastre.vista !== vista) return;
                var d = arrastre.desde;
                var t = medir(vista) || { ancho: 100 * d.zoom, alto: 100 * d.zoom };
                var ancho = vista.clientWidth, alto = vista.clientHeight;
                poner(limitarEncuadre({
                    x: correr(d.x, e.clientX - arrastre.x, ancho, ancho * t.ancho / 100),
                    y: correr(d.y, e.clientY - arrastre.y, alto, alto * t.alto / 100),
                    zoom: d.zoom,
                }));
            });
            ['pointerup', 'pointercancel'].forEach(function (tipo) {
                vista.addEventListener(tipo, function () { arrastre = null; });
            });
        });
        barra.addEventListener('input', function () {
            var e = leer();
            poner(limitarEncuadre({ x: e.x, y: e.y, zoom: Number(barra.value) }));
        });
        centrar.addEventListener('click', function () {
            poner(CENTRO);
            barra.value = 1;
        });
    }

    /* La forma de la foto del producto (ancho / alto), o 0 si todavía no cargó. */
    function formaFicha() {
        var img = $('f-vista').querySelector('img');
        return img && img.naturalWidth ? img.naturalWidth / img.naturalHeight : 0;
    }

    function ponerEncuadreFicha(nuevo) {
        encuadreFicha = nuevo;
        $('f-zoom').value = nuevo.zoom;
        var img = $('f-vista').querySelector('img');
        if (img) window.Catalogo.aplicarEncuadre(img, encuadreFicha);
    }

    encuadrable([$('f-vista')], $('f-zoom'), $('f-centrar'),
        function () { return encuadreFicha; },
        ponerEncuadreFicha,
        function () {
            var forma = formaFicha();
            return forma ? window.Catalogo.tamanoEncuadre(forma, 1, encuadreFicha.zoom) : null;
        });

    /* "Foto entera": el zoom justo para que entre toda en el círculo, con las esquinas: la diagonal de la foto
     * mide lo mismo que el círculo. */
    $('f-entera').addEventListener('click', function () {
        var forma = formaFicha();
        if (!forma) return;
        var t = window.Catalogo.tamanoEncuadre(forma, 1, 1);
        ponerEncuadreFicha(limitarEncuadre({ x: 50, y: 50, zoom: Math.floor(10000 / Math.hypot(t.ancho, t.alto)) / 100 }));
    });

    $('f-borrar').addEventListener('click', function (e) {
        var b = e.target;
        if (!b.dataset.seguro) {
            b.dataset.seguro = '1';
            b.textContent = '¿Seguro? Tocá de nuevo';
            return;
        }
        productos.splice(editando, 1);
        marcar(true);
        pintarLista();
        $('ficha').close();
    });

    $('form-ficha').addEventListener('submit', function (e) {
        e.preventDefault();
        var nombre = $('f-nombre').value.trim();
        if (!nombre) { $('error-ficha').textContent = 'Falta el nombre.'; return; }
        var repetido = productos.some(function (p, j) { return j !== editando && claveDe(p.nombre) === claveDe(nombre); });
        if (repetido) {
            $('error-ficha').textContent = 'Ya hay un producto que se llama así. Para cambiarlo, tocalo en la lista.';
            return;
        }
        var detalles = [];
        $('f-detalles').querySelectorAll('.dato').forEach(function (fila) {
            var campos = fila.querySelectorAll('input');
            var clave = campos[0].value.trim(), valor = campos[1].value.trim();
            if (clave && valor) detalles.push([clave, valor]);
        });
        var producto = {
            id: editando >= 0 ? productos[editando].id : undefined,
            nombre: nombre,
            precio: $('f-precio').value,
            descripcion: $('f-descripcion').value.trim(),
            emoji: $('f-emoji').value.trim(),
            foto: fotoFicha,
            encuadre: fotoFicha ? encuadreFicha : undefined,
            detalles: detalles,
        };
        if (editando >= 0) productos[editando] = producto;
        else productos.push(producto);
        marcar(true);
        pintarLista();
        $('ficha').close();
    });

    /* La foto se achica a 1000 px y se sube apenas se elige; queda en el producto al tocar "Listo". */
    function achicar(archivo, lado) {
        return createImageBitmap(archivo, { imageOrientation: 'from-image' }).then(function (bmp) {
            var escala = Math.min(1, (lado || 1000) / Math.max(bmp.width, bmp.height));
            var lienzo = document.createElement('canvas');
            lienzo.width = Math.round(bmp.width * escala);
            lienzo.height = Math.round(bmp.height * escala);
            lienzo.getContext('2d').drawImage(bmp, 0, 0, lienzo.width, lienzo.height);
            return new Promise(function (ok) { lienzo.toBlob(ok, 'image/jpeg', 0.82); });
        });
    }

    /* Un GIF va tal cual: achicarlo en el lienzo lo dejaría quieto. */
    var MAX_GIF = 2560 * 1024;

    $('f-foto').addEventListener('change', function (e) {
        var archivo = e.target.files[0];
        e.target.value = '';
        if (!archivo) return;
        var esGif = archivo.type === 'image/gif';
        if (esGif && archivo.size > MAX_GIF) {
            $('f-foto-estado').textContent = 'Ese GIF pesa más de 2,5 MB: probá con uno más corto o más chico.';
            return;
        }
        $('f-foto-estado').textContent = esGif ? 'Subiendo el GIF…' : 'Subiendo la foto…';
        $('f-listo').disabled = true;
        (esGif ? Promise.resolve(archivo) : achicar(archivo))
            .then(function (blob) {
                var tipo = esGif ? 'image/gif' : 'image/jpeg';
                return pedir('/foto', { method: 'POST', headers: { 'Content-Type': tipo, 'X-Codigo': codigo }, body: blob });
            })
            .then(function (r) { fotoFicha = r.foto; encuadreFicha = CENTRO; pintarFoto(); })
            .catch(function (error) { $('f-foto-estado').textContent = error.message || 'No se pudo subir la foto.'; })
            .finally(function () { $('f-listo').disabled = false; });
    });

    /* ---------- Importar el productos.csv de la clase ---------- */
    function leerCsv(texto) {
        var filas = [], fila = [], campo = '', comillas = false;
        texto = texto.replace(/^﻿/, '');
        for (var i = 0; i < texto.length; i++) {
            var c = texto[i];
            if (comillas) {
                if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
                else if (c === '"') comillas = false;
                else campo += c;
            } else if (c === '"') comillas = true;
            else if (c === ',' || c === ';') { fila.push(campo); campo = ''; }
            else if (c === '\n' || c === '\r') {
                if (c === '\r' && texto[i + 1] === '\n') i++;
                fila.push(campo); filas.push(fila); fila = []; campo = '';
            } else campo += c;
        }
        if (campo || fila.length) { fila.push(campo); filas.push(fila); }
        return filas.filter(function (f) { return f.some(function (v) { return v.trim(); }); });
    }

    /* "tiempo_de_entrega" se lee "Tiempo de entrega", como en detalles() de Python. */
    function nombreDeColumna(columna) {
        var t = columna.replace(/_/g, ' ').trim();
        return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
    }

    $('importar').addEventListener('change', function (e) {
        var archivo = e.target.files[0];
        e.target.value = '';
        if (!archivo) return;
        archivo.text().then(function (texto) {
            var filas = leerCsv(texto);
            var columnas = (filas.shift() || []).map(function (c) { return c.trim().toLowerCase(); });
            if (columnas.indexOf('nombre') < 0) {
                $('estado').textContent = 'Ese archivo no tiene la columna nombre: ¿es tu productos.csv?';
                return;
            }
            var basicas = ['nombre', 'precio', 'emoji', 'foto', 'descripcion'];
            var sumados = 0;
            filas.forEach(function (f) {
                var dato = {};
                columnas.forEach(function (c, k) { dato[c] = (f[k] || '').trim(); });
                if (!dato.nombre) return;
                var producto = {
                    nombre: dato.nombre,
                    precio: (dato.precio || '').replace(/\D/g, ''),
                    descripcion: dato.descripcion || '',
                    emoji: dato.emoji || '',
                    foto: dato.foto || '',
                    detalles: columnas.filter(function (c) { return basicas.indexOf(c) < 0 && dato[c]; })
                        .map(function (c) { return [nombreDeColumna(c), dato[c]]; }),
                };
                var j = productos.findIndex(function (p) { return claveDe(p.nombre) === claveDe(producto.nombre); });
                if (j >= 0) { producto.id = productos[j].id; productos[j] = producto; }
                else productos.push(producto);
                sumados++;
            });
            marcar(true);
            pintarLista();
            $('estado').textContent = sumados + ' productos importados. Revisalos y tocá Guardar cambios.';
        });
    });

    /* ---------- Cómo se ve: nombre, WhatsApp, colores y foto de fondo (con su encuadre) ----------
     * Lo elegido queda en "aspecto" y se guarda con "Guardar cambios", como los productos. Los
     * colores que no se leen se ajustan solos, igual que en el panel del curso. */
    var MAX_GIF_FONDO = 2560 * 1024;
    var imagenFondo = '';
    var archivoFondo = null;
    var veloFondo = 0.55;
    var encuadreFondo = CENTRO;
    var formaFondo = 0; // ancho / alto de la foto de fondo, cuando ya se midió
    var respetarColores = false;
    var coloresOriginales = null;
    var siguientePaleta = 0;

    /* El diseño: letras, botones, productos y adornos. La lista sale de catalogo.js (DISENOS), que
     * es el que después lo aplica en la página: así el editor nunca ofrece algo que la página no sabe. */
    var DISENOS = window.Catalogo.DISENOS;
    var POR_DEFECTO = { letras: 'elegante', botones: 'pildora', tarjetas: 'clasica', adornos: true };
    var diseno = Object.assign({}, POR_DEFECTO);
    // En el editor se cargan todas las letras de una vez, para que cada chip se vea con la suya
    Object.keys(DISENOS.letras).forEach(function (k) { window.Catalogo.cargarFuentes(DISENOS.letras[k].fuentes); });

    function armarOpciones(id, campo, opciones, conLetra) {
        $(id).replaceChildren.apply($(id), Object.keys(opciones).map(function (clave) {
            var b = document.createElement('button');
            b.type = 'button';
            b.dataset.valor = clave;
            b.textContent = conLetra ? opciones[clave].nombre : opciones[clave];
            if (conLetra) {
                b.style.fontFamily = opciones[clave].marca;
                b.style.fontWeight = opciones[clave].peso;
            }
            b.addEventListener('click', function () {
                diseno[campo] = clave;
                marcarDiseno();
                pintarMuestra();
            });
            return b;
        }));
    }
    armarOpciones('a-letras', 'letras', DISENOS.letras, true);
    armarOpciones('a-botones', 'botones', DISENOS.botones);
    armarOpciones('a-tarjetas', 'tarjetas', DISENOS.tarjetas);

    function marcarDiseno() {
        [['a-letras', 'letras'], ['a-botones', 'botones'], ['a-tarjetas', 'tarjetas']].forEach(function (par) {
            $(par[0]).querySelectorAll('button').forEach(function (b) {
                b.setAttribute('aria-pressed', String(b.dataset.valor === diseno[par[1]]));
            });
        });
        $('a-adornos').checked = diseno.adornos !== false;
    }

    $('a-adornos').addEventListener('change', function (e) {
        diseno.adornos = e.target.checked;
        pintarMuestra();
    });
    // Una combinación al azar de letras, botones y productos (los colores no se tocan)
    $('a-sorpresa').addEventListener('click', function () {
        ['letras', 'botones', 'tarjetas'].forEach(function (campo) {
            var claves = Object.keys(DISENOS[campo]).filter(function (k) { return k !== diseno[campo]; });
            diseno[campo] = claves[Math.floor(Math.random() * claves.length)];
        });
        marcarDiseno();
        pintarMuestra();
    });

    function coloresElegidos() {
        return { fondo: $('a-fondo').value, texto: $('a-texto').value, acento: $('a-acento').value };
    }

    function avisoColores(texto, conBoton) {
        $('a-aviso').hidden = !texto;
        $('a-aviso-texto').textContent = texto;
        $('a-mis-colores').hidden = !conBoton;
    }

    function muestras() {
        return Array.prototype.slice.call($('a-pantallas').querySelectorAll('.muestra'));
    }

    /* La forma de la foto de fondo: hace falta para saber de qué tamaño va en cada pantalla. */
    function medirFondo() {
        formaFondo = 0;
        if (!imagenFondo) return;
        var pedida = imagenFondo;
        var medida = new Image();
        medida.onload = function () {
            if (pedida !== imagenFondo) return; // ya eligieron otra
            formaFondo = medida.naturalWidth / medida.naturalHeight;
            pintarFotoFondo();
        };
        medida.src = window.Catalogo.fotoSrc(imagenFondo);
    }

    /* El tamaño de la foto de fondo en una pantalla, en % de la pantalla. */
    function tamanoFondo(muestra) {
        if (!formaFondo || !muestra.clientWidth || !muestra.clientHeight) return null;
        return window.Catalogo.tamanoEncuadre(formaFondo, muestra.clientWidth / muestra.clientHeight, encuadreFondo.zoom);
    }

    /* La foto de fondo en cada pantalla, con la misma cuenta que el catálogo: llena la pantalla con zoom 1,
     * y se agranda o se achica desde ahí; x e y dicen dónde va. */
    function pintarFotoFondo() {
        var e = encuadreFondo;
        muestras().forEach(function (muestra) {
            var foto = muestra.querySelector('.muestra-foto');
            var t = tamanoFondo(muestra);
            foto.style.backgroundImage = imagenFondo ? 'url("' + window.Catalogo.fotoSrc(imagenFondo) + '")' : '';
            foto.style.backgroundPosition = e.x + '% ' + e.y + '%';
            foto.style.backgroundSize = t ? t.ancho + '% ' + t.alto + '%' : 'cover';
            foto.style.transform = '';
            muestra.querySelector('.muestra-velo').style.opacity = imagenFondo ? veloFondo : 0;
            muestra.classList.toggle('movible', Boolean(imagenFondo));
        });
    }

    function pintarMuestra() {
        var elegidos = coloresElegidos();
        elegidos.respetarColores = respetarColores;
        var c = coloresLegibles(elegidos);
        muestras().forEach(function (muestra) {
            muestra.style.backgroundColor = c.fondo;
            muestra.querySelector('.muestra-velo').style.background = c.fondo;
            var nombre = muestra.querySelector('.muestra-nombre');
            nombre.textContent = $('a-nombre').value || catalogo.nombre;
            nombre.style.color = c.marca;
            muestra.querySelector('.muestra-producto').style.color = c.texto;
            muestra.querySelector('.muestra-precio').style.background = c.acento;
            muestra.querySelector('.muestra-precio').style.color = c.sobreAcento;
            muestra.querySelector('.muestra-boton').style.color = c.acento;
            // El diseño: la letra del nombre y del texto, y la forma de botones y productos
            var letras = DISENOS.letras[diseno.letras] || DISENOS.letras.elegante;
            nombre.style.fontFamily = letras.marca;
            nombre.style.fontWeight = letras.peso;
            nombre.style.fontSize = diseno.letras === 'elegante' || diseno.letras === 'artesanal' ? '' : '1.25rem';
            muestra.style.fontFamily = letras.texto;
            muestra.style.setProperty('--m-acento', c.acento);
            muestra.style.setProperty('--m-sobre', c.sobreAcento);
            muestra.dataset.botones = diseno.botones;
            muestra.dataset.tarjetas = diseno.tarjetas;
        });
        pintarFotoFondo();
        $('a-encuadre').hidden = !imagenFondo;
        $('a-aclarar').hidden = !imagenFondo;
        $('a-zoom').value = encuadreFondo.zoom;
        $('a-velo').value = veloFondo;
        $('a-sacar-foto').hidden = !imagenFondo;
        $('a-colores-foto').hidden = !archivoFondo;
        return c;
    }

    encuadrable(muestras(), $('a-zoom'), $('a-centrar'),
        function () { return encuadreFondo; },
        function (nuevo) { encuadreFondo = nuevo; $('a-zoom').value = nuevo.zoom; pintarFotoFondo(); },
        tamanoFondo);

    $('a-velo').addEventListener('input', function (e) {
        veloFondo = Number(e.target.value);
        pintarFotoFondo();
    });

    /* Al soltar un color: si no se lee, se cambia en el selector mismo, y se puede volver atrás. */
    function ajustarColores() {
        if (respetarColores) return;
        var elegidos = coloresElegidos();
        var c = coloresLegibles(elegidos);
        if (!c.avisos.length) return;
        coloresOriginales = elegidos;
        $('a-texto').value = c.texto;
        $('a-acento').value = c.acento;
        avisoColores(c.avisos.join(' ') + ' Ya está cambiado arriba y en la muestra.', true);
        pintarMuestra();
    }

    function ponerColores(p) {
        $('a-fondo').value = p.fondo;
        $('a-texto').value = p.texto;
        $('a-acento').value = p.acento;
        respetarColores = false;
        avisoColores('', false);
        ajustarColores();
        pintarMuestra();
    }

    function abrirAspecto() {
        var a = aspecto || dePagina || {}; // sin cambios guardados, la página como está publicada
        $('a-nombre').value = a.nombre || catalogo.nombre;
        $('a-whatsapp').value = (a.numero || '').replace(/^549/, '');
        $('a-fondo').value = a.fondo || DE_LA_CLASE.fondo;
        $('a-texto').value = a.texto || DE_LA_CLASE.texto;
        $('a-acento').value = a.acento || DE_LA_CLASE.acento;
        imagenFondo = a.imagen === 'pagina' ? (dePagina && dePagina.imagen) || '' : a.imagen || '';
        veloFondo = a.imagen ? a.velo : 0.55;
        encuadreFondo = a.imagen && a.encuadre ? limitarEncuadre(a.encuadre) : CENTRO;
        diseno = {
            letras: DISENOS.letras[a.letras] ? a.letras : POR_DEFECTO.letras,
            botones: DISENOS.botones[a.botones] ? a.botones : POR_DEFECTO.botones,
            tarjetas: DISENOS.tarjetas[a.tarjetas] ? a.tarjetas : POR_DEFECTO.tarjetas,
            adornos: a.adornos !== false,
        };
        marcarDiseno();
        archivoFondo = null;
        respetarColores = false;
        coloresOriginales = null;
        $('a-paleta').textContent = '';
        $('a-foto-estado').textContent = '';
        $('error-aspecto').textContent = '';
        avisoColores('', false);
        pintarMuestra();
        $('aspecto').showModal();
        medirFondo(); // con la ventana abierta, ya se sabe el tamaño de cada pantalla
    }

    $('abrir-aspecto').addEventListener('click', abrirAspecto);
    $('a-cancelar').addEventListener('click', function () { $('aspecto').close(); });
    $('form-aspecto').addEventListener('input', pintarMuestra);
    ['a-fondo', 'a-texto', 'a-acento'].forEach(function (id) { $(id).addEventListener('change', ajustarColores); });
    $('a-whatsapp').addEventListener('input', function (e) { e.target.value = e.target.value.replace(/\D/g, ''); });

    $('a-sugerir').addEventListener('click', function () {
        var p = PALETAS[siguientePaleta % PALETAS.length];
        ponerColores(p);
        $('a-paleta').textContent = p.nombre + ' · ' + ((siguientePaleta % PALETAS.length) + 1) + ' de ' + PALETAS.length + '. Tocá de nuevo para ver otra.';
        siguientePaleta++;
    });

    $('a-mis-colores').addEventListener('click', function () {
        if (!coloresOriginales) return;
        respetarColores = true;
        $('a-fondo').value = coloresOriginales.fondo;
        $('a-texto').value = coloresOriginales.texto;
        $('a-acento').value = coloresOriginales.acento;
        avisoColores('Van tus colores tal cual: algunas partes van a costar leerse.', false);
        pintarMuestra();
    });

    $('a-foto').addEventListener('change', function (e) {
        var archivo = e.target.files[0];
        e.target.value = '';
        if (!archivo) return;
        var esGif = archivo.type === 'image/gif';
        if (esGif && archivo.size > MAX_GIF_FONDO) {
            $('a-foto-estado').textContent = 'Ese GIF pesa más de 2,5 MB: probá con uno más corto o más chico.';
            return;
        }
        $('a-foto-estado').textContent = 'Subiendo la foto…';
        $('a-listo').disabled = true;
        (esGif ? Promise.resolve(archivo) : achicar(archivo, 1600))
            .then(function (blob) {
                return pedir('/foto', { method: 'POST', headers: { 'Content-Type': esGif ? 'image/gif' : 'image/jpeg', 'X-Codigo': codigo }, body: blob });
            })
            .then(function (r) {
                imagenFondo = r.foto;
                archivoFondo = archivo;
                encuadreFondo = CENTRO;
                $('a-foto-estado').textContent = '';
                pintarMuestra();
                medirFondo();
            })
            .catch(function (error) { $('a-foto-estado').textContent = error.message || 'No se pudo subir la foto.'; })
            .finally(function () { $('a-listo').disabled = false; });
    });

    $('a-sacar-foto').addEventListener('click', function () {
        imagenFondo = '';
        archivoFondo = null;
        encuadreFondo = CENTRO;
        formaFondo = 0;
        pintarMuestra();
    });

    $('a-colores-foto').addEventListener('click', function () {
        if (!archivoFondo) return;
        paletaDeFoto(archivoFondo).then(function (p) {
            ponerColores(p);
            $('a-paleta').textContent = 'Colores sacados de tu foto.';
        });
    });

    $('a-original').addEventListener('click', function () {
        aspecto = null;
        marcar(true);
        $('aspecto').close();
        $('estado').textContent = 'Vuelve al diseño con el que se armó. Tocá Guardar cambios.';
    });

    $('form-aspecto').addEventListener('submit', function (e) {
        e.preventDefault();
        var whatsapp = $('a-whatsapp').value;
        if (whatsapp && !/^\d{10}$/.test(whatsapp)) {
            $('error-aspecto').textContent = 'El WhatsApp son 10 números: la característica sin el 0 y el número sin el 15 (2215550000).';
            return;
        }
        var c = pintarMuestra();
        aspecto = {
            nombre: $('a-nombre').value.trim(),
            numero: whatsapp ? '549' + whatsapp : '',
            fondo: c.fondo,
            texto: c.texto,
            acento: c.acento,
            marca: c.marca,
            sobreAcento: c.sobreAcento,
            // La foto propia de la página no se sube: se guarda "pagina" y la pone la página misma
            imagen: dePagina && imagenFondo && imagenFondo === dePagina.imagen ? 'pagina' : imagenFondo,
            velo: imagenFondo ? veloFondo : 0,
            encuadre: imagenFondo ? encuadreFondo : undefined,
            letras: diseno.letras,
            botones: diseno.botones,
            tarjetas: diseno.tarjetas,
            adornos: diseno.adornos !== false,
        };
        marcar(true);
        $('aspecto').close();
    });

    /* ---------- Guardar ---------- */
    function marcar(cambio) {
        sinGuardar = cambio;
        $('guardar').disabled = !cambio;
        if (cambio) $('estado').textContent = 'Tenés cambios sin guardar.';
    }

    $('guardar').addEventListener('click', function () {
        $('guardar').disabled = true;
        $('estado').textContent = 'Guardando…';
        pedir('/catalogo', { method: 'PUT', body: JSON.stringify({ codigo: codigo, productos: productos, aspecto: aspecto }) })
            .then(function (cat) {
                productos = cat.productos;
                aspecto = cat.aspecto || null;
                guardado = { productos: cat.productos, aspecto: cat.aspecto || null };
                marcar(false);
                pintarLista();
                $('estado').textContent = 'Guardado. En un minuto se ve en tu catálogo.';
            })
            .catch(function (error) {
                $('guardar').disabled = false;
                $('estado').textContent = error.message;
            });
    });

    window.addEventListener('beforeunload', function (e) {
        if (sinGuardar) { e.preventDefault(); e.returnValue = ''; }
    });

    var recordado = leerLocal(LS_CODIGO);
    if (recordado) {
        $('codigo').value = recordado;
        entrar(recordado, true);
    }
})();
