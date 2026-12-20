'use strict';
/**
 * Prepara el frontend para que cargue rápido.
 *
 * Los .jsx y .css de public/ son el código que se edita. El navegador NO los
 * carga directamente: este script los une y los deja listos en public/dist/,
 * con un nombre que cambia cuando cambia el contenido (así el móvil puede
 * guardarlos para siempre), y apunta index.html a los archivos nuevos.
 *
 *   npm run construir              → SIEMPRE antes de subir cambios de public/
 *   node scripts/construir.cjs --comprobar   → falla si dist/ no está al día
 *                                              (lo ejecuta `npm test`)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const esbuild = require('esbuild');

const PUB = path.resolve(__dirname, '..', 'public');
const DIST = path.join(PUB, 'dist');
const JS = ['mock.js', 'api.js', 'ui.jsx', 'tweaks-panel.jsx', 'passkeys.jsx', 'screens-auth.jsx', 'arrastre.jsx', 'deshacer.jsx', 'sincronizar.jsx',
  'screens-calendar.jsx', 'screens-stats.jsx', 'registro.jsx', 'screens-changes.jsx', 'screens-notis-profile.jsx',
  'screens-admin.jsx', 'deslizar.jsx', 'app.jsx'];
const CSS = ['fuentes.css', 'app.css', 'calendar.css'];
const DESTINO = ['safari14', 'chrome87'];

// Sin \r: en Windows git puede guardar los archivos con otro fin de línea y el
// resultado (y su nombre) debe ser el mismo en todas partes.
const leer = (f) => fs.readFileSync(path.join(PUB, f), 'utf8').replace(/\r\n/g, '\n');
const huella = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 10);

function construir() {
  const js = JS.map((f) => esbuild.transformSync(leer(f), { loader: 'jsx', sourcefile: f, charset: 'utf8' }).code).join('\n');
  // Los nombres de las funciones se conservan: si una pantalla falla, el detalle
  // técnico que se ve en la captura sigue diciendo dónde.
  const app = esbuild.transformSync(js, { minifyWhitespace: true, minifySyntax: true, treeShaking: false, legalComments: 'none', charset: 'utf8', target: DESTINO }).code;
  const css = esbuild.transformSync(CSS.map(leer).join('\n'), { loader: 'css', minify: true, legalComments: 'none', charset: 'utf8', target: DESTINO }).code;
  const nombres = { js: `app-${huella(app)}.js`, css: `estilos-${huella(css)}.css` };
  const entre = (html, marca, dentro) => {
    const re = new RegExp(`(<!-- ${marca} -->)[\\s\\S]*?(<!-- /${marca} -->)`);
    if (!re.test(html)) throw new Error(`index.html: falta la marca ${marca}`);
    return html.replace(re, (_t, a, b) => `${a}${dentro}${b}`);
  };
  let html = leer('index.html');
  html = entre(html, 'dist:css', `<link rel="stylesheet" href="dist/${nombres.css}">`);
  html = entre(html, 'dist:js', `<script defer src="dist/${nombres.js}"></script>`);
  return { archivos: { [nombres.js]: app, [nombres.css]: css }, html };
}

const { archivos, html } = construir();

if (process.argv.includes('--comprobar')) {
  const hay = fs.existsSync(DIST) ? fs.readdirSync(DIST).sort() : [];
  const alDia = JSON.stringify(hay) === JSON.stringify(Object.keys(archivos).sort()) && leer('index.html') === html;
  if (!alDia) {
    console.error('❌ public/dist/ no está al día: ejecuta "npm run construir" antes de subir.');
    process.exit(1);
  }
  console.log('✅ public/dist/ está al día.');
} else {
  fs.mkdirSync(DIST, { recursive: true });
  for (const f of fs.readdirSync(DIST)) if (!archivos[f]) fs.unlinkSync(path.join(DIST, f));
  for (const [f, s] of Object.entries(archivos)) fs.writeFileSync(path.join(DIST, f), s);
  fs.writeFileSync(path.join(PUB, 'index.html'), html);
  for (const [f, s] of Object.entries(archivos)) console.log(`dist/${f}  ${(Buffer.byteLength(s) / 1024).toFixed(0)} KB`);
}
