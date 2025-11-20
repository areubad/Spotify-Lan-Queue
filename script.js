async function getJSON(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else e.setAttribute(k, v);
  });
  children.forEach(c => e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
  return e;
}

async function checkAuth() {
  try {
    const s = await getJSON('/api/status');
    const loginBtn = document.getElementById('loginBtn');
    const hint = document.getElementById('authHint');
    if (!s.authorized) {
      loginBtn.hidden = false;
      hint.textContent = 'You must authorize this server to control your Spotify.';
      loginBtn.onclick = () => { window.location.href = '/login'; };
    } else {
      loginBtn.hidden = true;
      hint.textContent = '';
    }
  } catch {}
}

async function doSearch(q) {
  const data = await getJSON('/api/search?q=' + encodeURIComponent(q));
  const container = document.getElementById('results');
  container.innerHTML = '';
  data.items.forEach(item => {
    const card = el('div', { class: 'card' },
      el('img', { src: item.image || '', alt: '', class: 'thumb' }),
      el('div', { class: 'meta' },
        el('div', { class: 'title' }, item.name),
        el('div', { class: 'sub' }, item.artists + (item.album ? ' — ' + item.album : '')),
        item.preview_url ? el('audio', { controls: true, src: item.preview_url }) : el('div', { class: 'noprev' }, 'No preview available'),
        el('button', { class: 'queue' }, 'Add to queue')
      )
    );
    card.querySelector('button.queue').onclick = async () => {
      try {
        await getJSON('/api/queue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uri: item.uri })
        });
        card.classList.add('queued');
        await refreshQueue();
      } catch (e) {
        alert('Failed to queue: ' + e.message);
      }
    };
    container.appendChild(card);
  });
}

async function refreshQueue() {
  try {
    const q = await getJSON('/api/current-queue');
    const np = document.getElementById('nowPlaying');
    const qq = document.getElementById('queue');
    np.innerHTML = '';
    qq.innerHTML = '';
    if (q.nowPlaying) {
      np.appendChild(el('div', { class: 'row' },
        el('img', { src: q.nowPlaying.image || '', class: 'thumb-sm' }),
        el('div', { class: 'meta' },
          el('div', { class: 'title' }, q.nowPlaying.name),
          el('div', { class: 'sub' }, q.nowPlaying.artists + (q.nowPlaying.album ? ' — ' + q.nowPlaying.album : ''))
        )
      ));
    } else {
      np.textContent = 'Nothing playing';
    }
    q.queue.forEach(t => {
      qq.appendChild(el('div', { class: 'row' },
        el('img', { src: t.image || '', class: 'thumb-sm' }),
        el('div', { class: 'meta' },
          el('div', { class: 'title' }, t.name),
          el('div', { class: 'sub' }, t.artists + (t.album ? ' — ' + t.album : ''))
        )
      ));
    });
  } catch (e) {
    // ignore
  }
}

window.addEventListener('DOMContentLoaded', () => {
  document.getElementById('searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = document.getElementById('q').value.trim();
    if (v) doSearch(v);
  });
  checkAuth();
  refreshQueue();
  setInterval(refreshQueue, 5000);
});
