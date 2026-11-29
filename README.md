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

## Running Tests

```bash
npm test
```

## Project Structure

- `server.js` — Express HTTP server, static hosting, WebSocket server, validation, history, and heartbeat
- `public/index.html` — Application layout (join screen, users sidebar, chat view)
- `public/style.css` — Responsive styles with light/dark theme support
- `public/script.js` — WebSocket client, reconnection, typing indicators, and XSS-safe DOM rendering
- `test/server.test.js` — Integration tests for HTTP routes and WebSocket flows
- `package.json` — Dependencies and npm scripts
