# iiucstrangers

Anonymous 1-to-1 text chat. No database, nothing saved.

## Run locally
    npm install
    npm start        # http://localhost:3000

## Deploy (GitHub + Render)
GitHub Pages can't run this (it needs a live Node server). So:
1. Push this folder to a GitHub repo.
2. On render.com: New > Web Service > pick the repo.
3. Build command: `npm install`  Start command: `npm start`

Add words to block in `filter.js`.
