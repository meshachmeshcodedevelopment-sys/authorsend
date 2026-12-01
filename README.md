# AuthorSend, developed by MeshCode

Upload author leads (the CSV from AuthorHunter), get a personalized email for every author, and send them one click at a time. Log in on any device to continue where you stopped.

## Folder structure
```
authorsend/
├── netlify.toml               Netlify config (publish = public, functions = netlify/functions)
├── package.json               needs @netlify/blobs
├── netlify/
│   ├── functions/auth.mjs     POST /api/auth   sign up / log in
│   ├── functions/data.mjs     GET/PUT /api/data   load / save lists, progress, settings
│   ├── functions/admin.mjs    GET/POST /api/admin   approve, suspend, delete users (admin only)
│   ├── functions/leaderboard.mjs  GET /api/leaderboard   ranked by emails sent
│   └── lib/core.mjs           password hashing, login tokens, sync logic
└── public/
    ├── index.html
    ├── css/style.css
    └── js/
        ├── app.js             the app
        ├── store.js           login + cross-device sync (batched to save Netlify credits)
        ├── messages.js        short + long message writer, seasons, services
        └── csv.js             CSV / paste import and export
```

## Deploy (same way as NitroSend / TurboSend)
Drag-and-drop does NOT work, because the functions need to be built.

**Option A: GitHub**
1. Create a new GitHub repo and upload everything in this folder.
2. Netlify → Add new site → Import an existing project → pick the repo.
3. Leave the build command empty. Netlify reads `netlify.toml`. Click Deploy.

**Option B: Netlify CLI**
```
npm install
npx netlify deploy --prod
```

Accounts and data are stored in Netlify Blobs automatically. There's no database to set up.

## Admin
- The admin account is **abahmeshach7@gmail.com**. Sign up with that email first. It's approved automatically and gets the Admin tab.
- Everyone else who signs up waits for approval. Approve or reject them under Admin → Waiting for approval.
- To use a different admin email, add an environment variable `ADMIN_EMAIL` in Netlify → Site settings → Environment variables, then redeploy.

Optional: add an environment variable `AUTH_SECRET` (any long random text) in Site settings → Environment variables. If you don't, AuthorSend creates one by itself the first time someone signs up.

## Saving Netlify credits
- Changes save on the device instantly, then sync to Netlify in one batch every 20 seconds, and again when the tab is closed.
- Sending 100 emails in a session is about 10 to 20 function calls, not 100.
- Click the sync pill at the top to force a sync.
