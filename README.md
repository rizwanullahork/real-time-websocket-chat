# Real-Time WebSocket Chat Application

A real-time chat application built with **Node.js**, **Express**, and **`ws`** on the backend and vanilla **HTML, CSS, and JavaScript** on the frontend.

## Features

- **Real-Time Messaging**: Instant two-way communication over WebSockets.
- **Unique Client Identity & Validation**: Server-side username and message validation, reserved/duplicate username checks, and unique sender IDs so messages align accurately.
- **Live Online Users Sidebar**: Real-time list and count of connected users.
- **Typing Indicators**: Shows when other participants are typing.
- **Recent Message History**: New or reconnecting clients receive the latest 50 messages without duplicates.
- **Auto-Reconnect with Exponential Backoff**: Automatically reconnects on network drops without spamming system notices.
- **Smart ServerBot & Slash Commands**:
  - `/help` — Show available bot commands
  - `/users` — List currently online users
  - `/time` — Show current server UTC time
  - `/clear` — Clear your local chat view
  - `@bot <message>` — Mention ServerBot in any room message (or chat solo) for an automated reply
- **Dark & Light Theme**: Toggleable theme saved in `localStorage`.
- **Health Endpoint & Heartbeat**: `/health` HTTP check and WebSocket ping/pong cleanup for stale connections.

## Prerequisites

- [Node.js](https://nodejs.org/) v18+ (tested on Node v24)

## Installation & Running

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the server:
   ```bash
   npm start
   ```
   For development with auto-reload:
   ```bash
   npm run dev
   ```

3. Open your browser to:
   ```
   http://localhost:3000
   ```
   Open multiple tabs or browsers to test multi-user real-time chat.

## Deploying to Vercel

Vercel Serverless Functions cannot host a persistent `ws` WebSocket server, so when deployed on Vercel the app automatically runs in **Pusher Channels + Vercel Serverless API** mode (`/api/*` + `public/`).

1. Create a free app on [Pusher Channels](https://pusher.com/channels) and copy your **App ID**, **Key**, **Secret**, and **Cluster**.
2. Push this repository to GitHub and import it into [Vercel](https://vercel.com/).
3. In your Vercel project **Settings → Environment Variables**, add:
   - `PUSHER_APP_ID`
   - `PUSHER_KEY`
   - `PUSHER_SECRET`
   - `PUSHER_CLUSTER`
4. Deploy! Vercel serves `public/` statically and runs `/api/config`, `/api/pusher-auth`, `/api/message`, `/api/typing`, and `/api/health` (also rewritten to `/health`).

## Running Tests

```bash
npm test
```

## Project Structure

- `server.js` — Local Express HTTP + WebSocket (`ws`) server
- `lib/chat-core.js` — Shared validation, constants, and ServerBot command/reply logic
- `lib/pusher-client.js` — Shared Pusher SDK configuration and request helpers for Vercel
- `api/config.js` — Returns client transport configuration (`pusher` vs `ws`)
- `api/pusher-auth.js` — Presence channel authorization (`presence-chat`)
- `api/message.js` — Message validation, slash commands, and Pusher broadcasts
- `api/typing.js` — Typing indicator broadcasts via Pusher
- `api/health.js` — Serverless health check (`/health`)
- `vercel.json` — Vercel rewrite configuration
- `.env.example` — Template for required Pusher environment variables
- `public/index.html` — Application layout (join screen, users sidebar, chat view)
- `public/style.css` — Responsive styles with light/dark theme support
- `public/script.js` — Unified WebSocket (local) and Pusher (Vercel) chat client
- `test/server.test.js` — Integration tests for local HTTP routes and WebSocket flows
- `test/vercel-api.test.js` — Unit tests for shared chat core and Vercel API handlers
- `package.json` — Dependencies and npm scripts
