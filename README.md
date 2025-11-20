# Spotify LAN Queue

A tiny LAN website to search and add songs to your desktop Spotify queue.

## Prereqs
- Spotify Premium on the Main account
- Desktop Spotify app running (start playback at least once so the device is active)
- Node.js LTS installed

## Setup
1) Create a Spotify app at https://developer.spotify.com/dashboard
   - Add redirect URI: `http://localhost:3000/callback`
2) Copy `.env.example` to `.env` and fill:
```
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...
REDIRECT_URI=http://localhost:3000/callback
PORT=3000
```
3) Install deps (if not already):
```
npm install
```

## Run
```
npm start
```
- First time: open http://localhost:3000 and click "Authorize with Spotify"
- On phones: find your PC's LAN IP (e.g. 192.168.x.x) and open http://<LAN-IP>:3000

## Notes
- "Add to queue" uses the Web API and targets your active device automatically. Make sure your desktop Spotify is open and active.
- The site is open access on your LAN. Anyone connected can queue songs.
- The app stores a refresh token in `server/tokens.json`. Delete it to re-auth.
