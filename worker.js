import page from './dashboard.html';
import webBrowser from './webbrowser.html';
const H = { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const J = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: H });

export default {
  async fetch(r, env) {
    const p = new URL(r.url).pathname;
    if (r.method === 'OPTIONS') return J({});
    if (p === '/browser') return new Response(webBrowser, { headers: { 'content-type': 'text/html' } });
    if (p === '/') return new Response(page, { headers: { 'content-type': 'text/html' } });
    const get = async (k, d) => JSON.parse((await env.DB.get(k)) || 'null') ?? d;
    const put = (k, v) => env.DB.put(k, JSON.stringify(v));
    const settings = () => get('settings', { blocked: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'], keywords: [], lock: null });

    if (p === '/api/heartbeat' && r.method === 'POST') {
      const b = await r.json();
      if (!b.id) return J({}, 400);
      const st = await get('students', {});
      st[b.id] = { name: b.name, tabs: b.tabs, active: b.active, seen: Date.now() };
      await put('students', st);
      if (b.events?.length) {
        const log = await get('log', []);
        b.events.forEach(e => log.push({ ...e, name: b.name }));
        await put('log', log.slice(-200));
      }
      const cmds = await get('q:' + b.id, []);
      if (cmds.length) await put('q:' + b.id, []);
      return J({ settings: await settings(), cmds });
    }


    if (p === '/proxy') {
      const q = new URL(r.url).searchParams;
      if (q.get('key') !== env.ADMIN_KEY) return new Response('bad key', { status: 401 });
      let t;
      try { t = new URL(q.get('url')); } catch (e) { return new Response('bad url', { status: 400 }); }
      if (!/^https?:$/.test(t.protocol)) return new Response('bad url', { status: 400 });
      const set = await settings();
      const hh = t.hostname.replace(/^www\./, '').toLowerCase();
      const mt = d => hh === d || hh.endsWith('.' + d);
      const bad = (set.blocked || []).find(d => mt(d.toLowerCase())) || (set.keywords || []).find(k => k && t.href.toLowerCase().includes(k.toLowerCase())) || (set.lock && !mt(set.lock.toLowerCase()));
      if (bad) {
        const lg = await get('log', []); lg.push({ t: Date.now(), url: t.href, name: 'Web Browser' }); await put('log', lg.slice(-200));
        return new Response('<body style="font:20px sans-serif;text-align:center;margin-top:15vh;background:#111;color:#eee"><h1>Blocked</h1><p>This page is not available right now at school.</p></body>', { headers: { 'content-type': 'text/html' } });
      }
      let res; try { res = await fetch(t, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36', 'accept-language': 'en-US,en;q=0.9' } }); } catch (err) { return new Response('<body style="font:18px sans-serif;text-align:center;margin-top:15vh"><h2>Could not load this page</h2><p>The site did not respond or blocks this test browser.</p></body>', { status: 502, headers: { 'content-type': 'text/html' } }); }
      const h = new Headers(res.headers); h.set('cache-control', 'no-store');
      ['x-frame-options', 'content-security-policy', 'content-security-policy-report-only', 'content-encoding', 'content-length'].forEach(k => h.delete(k));
      if (!(h.get('content-type') || '').includes('text/html')) return new Response(res.body, { status: res.status, headers: h });
      const inject = '<base href="' + res.url + '"><script>window.open=function(u){if(u)parent.postMessage({go:new URL(u,document.baseURI).href},"*")};addEventListener("load",function(){parent.postMessage({title:document.title},"*")});' +
        'document.addEventListener("click",function(e){var a=e.target.closest("a[href]");if(!a||/^javascript/i.test(a.href))return;e.preventDefault();parent.postMessage({go:a.href},"*")},true);' +
        'document.addEventListener("submit",function(e){e.preventDefault();var f=e.target,u=new URL(f.action||document.baseURI);new FormData(f).forEach(function(v,k){u.searchParams.set(k,v)});parent.postMessage({go:u.href},"*")},true);' +
        '</script>';
      let html = await res.text();
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + inject) : inject + html;
      return new Response(html, { status: res.status, headers: h });
    }

    if (r.headers.get('x-key') !== env.ADMIN_KEY) return J({ error: 'bad key' }, 401);

    if (p === '/api/state') return J({ students: await get('students', {}), settings: await settings(), log: await get('log', []) });
    if (p === '/api/testlog' && r.method === 'POST') {
      const b = await r.json(); const log = await get('log', []);
      log.push({ t: Date.now(), url: b.url, name: 'Test browser' });
      await put('log', log.slice(-200)); return J({ ok: 1 });
    }
    if (p === '/api/settings' && r.method === 'POST') { await put('settings', await r.json()); return J({ ok: 1 }); }
    if (p === '/api/command' && r.method === 'POST') {
      const c = await r.json();
      const ids = c.to === 'all' ? Object.keys(await get('students', {})) : [c.to];
      for (const id of ids) { const q = await get('q:' + id, []); q.push({ type: c.type, data: c.data }); await put('q:' + id, q); }
      return J({ ok: 1 });
    }
    return J({ error: 'not found' }, 404);
  }
};
