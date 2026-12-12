import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const read = (name) => readFile(path.join(root, name), 'utf8');
test('public pages expose accessible Argentina Spanish registration, recovery and download routes', async () => {
 const [reg, reset, downloads] = await Promise.all(['registro/index.html','recuperar/index.html','descargas/index.html'].map(read));
 for (const html of [reg,reset,downloads]) { assert.match(html, /lang="es-AR"/); assert.match(html, /public-assets\/account\.css/); assert.match(html, /public-assets\/account\.js/); assert.match(html, /role="status"/); assert.match(html, /\/registro\//); assert.match(html, /\/recuperar\//); assert.match(html, /\/descargas\//); assert.doesNotMatch(html, /<script(?![^>]*src=)|<style\b/i); }
 for (const html of [reg,reset,downloads]) { assert.match(html, /portal-assets\/site\.css/); assert.match(html, /aria-label="Navegación principal"/); assert.match(html, /aria-current="page"/); }
 assert.match(reg, /gratis 20 días/); assert.match(reg, /20 días corridos empiezan con tu primer ingreso exitoso/); assert.match(reg, /No necesitás tarjeta/);
 assert.match(reset, /Restablecer contraseña/); assert.match(downloads, /Elegí tu equipo/); assert.match(downloads, /Instalación y primer inicio/);
});
test('account client follows JSON API contracts and avoids persistent token storage or HTML injection', async () => {
 const js = await read('public-assets/account.js');
 for (const fragment of ['registration/start','registration/complete','password-reset/start','password-reset/complete','/public/api/config','businessName','token','textContent','429','503']) assert.ok(js.includes(fragment), `expected ${fragment}`);
 assert.match(js, /La próxima vez que inicies sesión en el programa, usá tu contraseña nueva\. El PIN del personal no cambia\./); assert.match(js, /Abrí el programa e iniciá sesión con el correo y la contraseña del negocio\. Después, configurá el PIN del administrador\./); assert.doesNotMatch(js, /Configuración → Licencia/); assert.match(js, /result\.trialDays === 30 \? 30 : 20/);
 const downloadGuide = await read('descargas/index.html'); assert.match(downloadGuide, /<h3>Creá tu cuenta si todavía no la tenés<\/h3>[\s\S]*?<h3>Ingresá al negocio<\/h3>[\s\S]*?Abrí el programa e iniciá sesión[\s\S]*?<h3>Prepará el acceso local<\/h3>[\s\S]*?Después, configurá el PIN del administrador/); assert.doesNotMatch(downloadGuide, /Configuración → Licencia/);
 assert.doesNotMatch(js, /localStorage|sessionStorage|innerHTML/);
});
test('staging copies public site into dist/public', async () => { const stage = await readFile(path.join(root, '../scripts/stage-panel.mjs'), 'utf8'); assert.match(stage, /publicSource/); assert.match(stage, /dist\/public/); });
