/* eslint-disable */
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const fs = require('fs');
const https = require('https');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const app = express();
app.use(cors());
app.use(express.json());

// Serve static frontend
app.use(express.static(path.join(__dirname, '..', 'public')));

const PORT = process.env.PORT || 3000;
const HTTPS_CALLBACK_PORT = process.env.HTTPS_CALLBACK_PORT || 3001;
const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;
const REDIRECT_URI = process.env.REDIRECT_URI || `https://localhost:${HTTPS_CALLBACK_PORT}/callback`;

const TOKENS_PATH = path.join(__dirname, 'tokens.json');

function readTokens() {
  try {
    return JSON.parse(fs.readFileSync(TOKENS_PATH, 'utf8'));
  } catch (_) {
    return { access_token: null, refresh_token: null, expires_at: 0 };
  }
}

function writeTokens(data) {
  fs.writeFileSync(TOKENS_PATH, JSON.stringify(data, null, 2));
}

async function refreshAccessTokenIfNeeded() {
  const tokens = readTokens();
  const now = Math.floor(Date.now() / 1000);
  if (!tokens.refresh_token) return null;
  if (tokens.access_token && tokens.expires_at && tokens.expires_at - 60 > now) {
    return tokens.access_token;
  }
  // refresh
  const params = new URLSearchParams();
  params.append('grant_type', 'refresh_token');
  params.append('refresh_token', tokens.refresh_token);
  const basic = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const resp = await axios.post('https://accounts.spotify.com/api/token', params, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}` },
  });
  const { access_token, expires_in, refresh_token } = resp.data;
  const newTokens = {
    access_token,
    refresh_token: refresh_token || tokens.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + (expires_in || 3600),
  };
  writeTokens(newTokens);
  return newTokens.access_token;
}

function requireEnv(res) {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    res.status(500).json({ error: 'Missing SPOTIFY_CLIENT_ID/SECRET in .env' });
    return false;
  }
  return true;
}

// Auth endpoints
app.get('/login', (req, res) => {
  if (!requireEnv(res)) return;
  const scope = [
    'user-read-playback-state',
    'user-modify-playback-state',
    'user-read-currently-playing',
  ].join(' ');
  const state = Math.random().toString(36).slice(2);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    scope,
    redirect_uri: REDIRECT_URI,
    state,
    show_dialog: 'false',
  });
  res.redirect(`https://accounts.spotify.com/authorize?${params.toString()}`);
});

app.get('/callback', async (req, res) => {
  try {
    const { code } = req.query;
    const params = new URLSearchParams();
    params.append('grant_type', 'authorization_code');
    params.append('code', code);
    params.append('redirect_uri', REDIRECT_URI);
    const basic = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
    const tokenResp = await axios.post('https://accounts.spotify.com/api/token', params, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}` },
    });
    const { access_token, refresh_token, expires_in } = tokenResp.data;
    writeTokens({
      access_token,
      refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (expires_in || 3600),
    });
    res.redirect('/');
  } catch (e) {
    console.error(e?.response?.data || e.message);
    res.status(500).send('Auth failed');
  }
});

// API helpers
async function spotifyApi(method, url, data) {
  const token = await refreshAccessTokenIfNeeded();
  if (!token) throw new Error('Not authorized. Visit /login first.');
  return axios({
    method,
    url: `https://api.spotify.com/v1${url}`,
    data,
    headers: { Authorization: `Bearer ${token}` },
    validateStatus: () => true,
  });
}

app.get('/api/status', async (req, res) => {
  try {
    const token = await refreshAccessTokenIfNeeded();
    res.json({ authorized: !!token, redirectUri: REDIRECT_URI });
  } catch (e) {
    res.json({ authorized: false, error: e.message });
  }
});

app.get('/api/search', async (req, res) => {
  try {
    const q = (req.query.q || '').toString().trim();
    if (!q) return res.json({ items: [] });
    const r = await spotifyApi('get', `/search?type=track&limit=5&q=${encodeURIComponent(q)}`);
    if (r.status === 401) return res.status(401).json({ error: 'Unauthorized' });
    if (r.status >= 400) return res.status(r.status).json(r.data);
    const items = (r.data?.tracks?.items || []).map(t => ({
      id: t.id,
      name: t.name,
      artists: t.artists?.map(a => a.name).join(', '),
      album: t.album?.name,
      uri: t.uri,
      preview_url: t.preview_url || null,
      image: t.album?.images?.[1]?.url || t.album?.images?.[0]?.url || null,
    }));
    res.json({ items });
  } catch (e) {
    res.status(500).json({ error: 'Search failed', detail: e.message });
  }
});

app.post('/api/queue', async (req, res) => {
  try {
    const { uri } = req.body || {};
    if (!uri) return res.status(400).json({ error: 'Missing uri' });
    const r = await spotifyApi('post', `/me/player/queue?uri=${encodeURIComponent(uri)}`);
    if (r.status === 204) return res.json({ ok: true });
    if (r.status >= 400) return res.status(r.status).json(r.data);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Queue failed', detail: e.message });
  }
});

app.get('/api/current-queue', async (req, res) => {
  try {
    const r = await spotifyApi('get', '/me/player/queue');
    if (r.status >= 400) return res.status(r.status).json(r.data);
    const nowPlaying = r.data?.currently_playing;
    const queue = (r.data?.queue || []).map(t => ({
      id: t.id,
      name: t.name,
      artists: t.artists?.map(a => a.name).join(', '),
      album: t.album?.name,
      image: t.album?.images?.[2]?.url || t.album?.images?.[1]?.url || t.album?.images?.[0]?.url || null,
    }));
    res.json({
      nowPlaying: nowPlaying ? {
        id: nowPlaying.id,
        name: nowPlaying.name,
        artists: nowPlaying.artists?.map(a => a.name).join(', '),
        album: nowPlaying.album?.name,
        image: nowPlaying.album?.images?.[1]?.url || null,
      } : null,
      queue,
    });
  } catch (e) {
    res.status(500).json({ error: 'Fetch queue failed', detail: e.message });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`HTTP site:  http://localhost:${PORT}`);
});

// Start HTTPS callback server only if the REDIRECT_URI uses https
if (REDIRECT_URI.startsWith('https://')) {
  try {
    const key = fs.readFileSync(path.join(__dirname, '..', 'certs', 'localhost-key.pem'));
    const cert = fs.readFileSync(path.join(__dirname, '..', 'certs', 'localhost.pem'));
    https.createServer({ key, cert }, app).listen(HTTPS_CALLBACK_PORT, '127.0.0.1', () => {
      console.log(`HTTPS cb:  https://localhost:${HTTPS_CALLBACK_PORT}`);
    });
  } catch (e) {
    console.warn('HTTPS callback server not started:', e.message);
  }
}
