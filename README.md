# NEURA — Personal AI Chatbot (V3)

A mobile-friendly neon chat UI with a server-side provider API proxy and a private login screen.

## Local run
1. Use Node.js 18.17 or newer.
2. Copy `.env.example` to `.env`.
3. Set `ABLITERATION_API_KEY` to your provider key.
4. Keep `AUTH_USERNAME=adi` or change it. Set `AUTH_PASSWORD` to a NEW, unique password (do not reuse a password shared in chat).
5. Set `SESSION_SECRET` to a long random value. Generate one with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
6. Run `npm install`, then `npm start`.
7. Open `http://localhost:3000`.

## Deploy on Render
1. Upload the project folder to a private GitHub repository.
2. Create a Render Web Service from that repository.
3. Build command: `npm install`; Start command: `npm start`.
4. In Render → Environment, add these variables:
   - `ABLITERATION_API_KEY` = your provider API key
   - `ABLITERATION_MODEL` = `abliterated-model` (only if supported by your provider)
   - `AUTH_USERNAME` = `adi`
   - `AUTH_PASSWORD` = a NEW unique password chosen by you
   - `SESSION_SECRET` = a random secret generated with the command above
5. Deploy. The login page appears before the chat workspace.

## Security notes
- The login password, session secret, and provider API key must be configured as server environment variables. They are not included in the ZIP or browser code.
- The login uses a signed, HttpOnly, SameSite=Strict cookie with a 12-hour expiry. HTTPS hosting enables the Secure cookie flag.
- Login attempts are limited to 5 per 15 minutes per IP; chat requests are limited to 20 per minute per IP.
- Do not commit `.env`, and do not paste real API keys or passwords into public repositories or chat messages.
- This package has not made a live request to the provider. Confirm endpoint/model and account limits in your provider dashboard.
