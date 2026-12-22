package io.github.mightyhelper.kalymos.relay;

/** Page served at http://127.0.0.1:8765/ to check the relay from Quest Browser without any other site. */
final class MonitorPage {
    private MonitorPage() {}

    static final String HTML = """
            <!doctype html>
            <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Kalymos relay monitor</title>
            <style>
              body { margin:0; background:#0e0f12; color:#e8e6e1; font:18px/1.45 system-ui,sans-serif; }
              main { max-width:760px; margin:0 auto; padding:24px 20px; }
              h1 { font-size:22px; font-weight:600; } h1 span { color:#8b8f98; font-weight:400; }
              .box { background:#17191e; border:1px solid #262a31; border-radius:14px; padding:16px; margin-bottom:14px; }
              #status { font-weight:600; } .dim { color:#8b8f98; font-size:15px; }
              pre { font:14px/1.5 ui-monospace,monospace; max-height:420px; overflow:auto; margin:0; white-space:pre-wrap; }
              .on { color:#5fc28a; } .off { color:#7fa7d9; } .cc { color:#c9a96e; }
            </style></head>
            <body><main>
              <h1>Kalymos <span>relay monitor</span></h1>
              <div class="box"><div id="ws">WebSocket: connecting…</div><div id="status">Relay: …</div><div class="dim" id="counts"></div></div>
              <div class="box"><pre id="log">Press a key on the piano.</pre></div>
            </main>
            <script>
              const $ = (id) => document.getElementById(id);
              const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
              const lines = []; let ons = 0, offs = 0;
              function log(text, cls) {
                const s = document.createElement('span'); s.className = cls;
                s.textContent = new Date().toISOString().slice(11, 23) + '  ' + text;
                lines.unshift(s); lines.length = Math.min(lines.length, 200);
                $('log').replaceChildren(...lines.flatMap((x, i) => i ? ['\\n', x] : [x]));
              }
              function connect() {
                const ws = new WebSocket('ws://' + location.host + '/');
                ws.onopen = () => { $('ws').textContent = 'WebSocket: connected (' + ws.url + ')'; };
                ws.onclose = () => { $('ws').textContent = 'WebSocket: closed, retrying…'; setTimeout(connect, 1500); };
                ws.onmessage = (e) => {
                  const m = JSON.parse(e.data);
                  if (m.type === 'status') { $('status').textContent = 'Relay: ' + m.state + (m.device ? ' · ' + m.device : '') + (m.detail ? ' · ' + m.detail : ''); return; }
                  if (m.type !== 'midi') return;
                  const [st, d1, d2] = m.data; const kind = st & 0xf0; const tag = m.test ? ' (test)' : '';
                  const name = names[d1 % 12] + (Math.floor(d1 / 12) - 1);
                  if (kind === 0x90 && d2 > 0) { ons++; log('NOTE ON   ' + name + ' #' + d1 + ' vel ' + d2 + tag, 'on'); }
                  else if (kind === 0x80 || kind === 0x90) { offs++; log('NOTE OFF  ' + name + ' #' + d1 + tag, 'off'); }
                  else if (st !== 0xf8 && st !== 0xfe) log(m.data.map((b) => b.toString(16).padStart(2, '0')).join(' '), 'cc');
                  $('counts').textContent = 'note-on ' + ons + ' · note-off ' + offs;
                };
              }
              connect();
            </script></body></html>
            """;
}
