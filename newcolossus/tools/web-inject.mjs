import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {now} from './catalog.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
function replaceOnce(text, before, after) {
  const start = text.indexOf(before);
  assert(start >= 0 && start === text.lastIndexOf(before), 'Expected one match for ' + before.slice(0, 60));
  return text.replace(before, () => after);
}

export function webInject(source,expected) {
  let js = read(source);
  assert.equal(createHash('sha256').update(js).digest('hex'),
    expected,
    'Review the prepared desktop injection before building the web variant');
  js = replaceOnce(js, 'location.origin === "http://tauri.localhost"', 'location.protocol === "file:"');
  const shim = js.match(/    function GM_xmlhttpRequest\(o\) \{[\s\S]*?(?=    \/\/ Per-script closures)/);
  assert(shim);
  js = replaceOnce(js, shim[0], read('extensions/prelude-web.js').trimEnd() + '\n');
  const fallback = js.match(/    let code;\r?\n([\s\S]*?)(?=    const lines=code.split)/);
  assert(fallback);
  js = replaceOnce(js, fallback[0], replaceOnce(read('extensions/source-web.js'),
    '      /*READ_ORIGINAL*/', fallback[1].trimEnd().replace(/^/gm, '  ')));
  if (source === 'extensions/inject-webdav.js') {
    js = replaceOnce(js, "install('WebDAV',()=>{", "install('WebDAV',()=>{\n  const fullMode = new URLSearchParams(location.search).get('nc-web-full') === '1';");
    js = replaceOnce(js, '<strong>WebDAV 云存档</strong>',
      "<strong>WebDAV 云存档</strong><small>'+(fullMode?'启动脚本模式':'浏览器直开模式')+'</small>");
    const failure = "'请求失败，请检查网络、证书、重定向或本机存储'";
    js = replaceOnce(js, failure, "(fullMode ? " + failure +
      " : '请求失败，请检查网络、证书和重定向。可能是浏览器跨源限制 WebDAV；请使用文件夹内启动脚本，或让 WebDAV 服务允许 CORS')");
  } else {
    assert.doesNotMatch(js,/webdav|nc-cloud|nc-dav|nc-web-full|启动脚本模式|云存档/i);
  }
  // file: images requested with anonymous CORS cannot feed the WebGL canvas.
  const tankTiles = {};
  for (const {rcTank} of Object.values(now.ITEMS)) {
    if (!rcTank) continue;
    for (const id of [rcTank.wall,rcTank.valve,rcTank.gauge]) {
      const icon = now.ITEMS[id].icon, file = now.TEXTURE_FILES[icon];
      assert.match(file,/^[\w-]+\.png$/);
      tankTiles[icon] = 'data:image/png;base64,' + readFileSync('web/assets/'+file).toString('base64');
    }
  }
  assert.equal(Object.keys(tankTiles).length,12);
  js = replaceOnce(js, 'loadHostImg(assetURL(icon))', 'loadHostImg(('+JSON.stringify(tankTiles)+')[icon])');
  assert.doesNotMatch(js, /tauri/i);
  new vm.Script(js);
  return js;
}

export function webSources(html) {
  const names = new Set();
  for (const [, , name] of html.matchAll(/<script\b[^>]*?\ssrc\s*=\s*(["'])(.*?)\1/gi)) {
    if (/^(ui\/)?[a-z0-9-]+\.js$/i.test(name)) names.add(name);
  }
  assert.equal(names.size, 127, 'Unexpected game script list');
  const sources = {};
  for (const name of names) {
    if (/^(content|machine-sound-data|orbit-rocket-models|catalog-pinyin|native-launch-data)\.js$/.test(name)) continue;
    sources[name] = read('web/' + name);
  }
  assert.equal(Object.keys(sources).length, 122, 'Unexpected source index size');
  const js = 'window.__NC_WEB_SOURCES__=' + JSON.stringify(sources) + ';\n';
  new vm.Script(js);
  return js;
}
