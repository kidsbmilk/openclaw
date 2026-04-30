---
summary: "Custom WebSocket channel — connect your own WebSocket server and chat with OpenClaw"
read_when:
  - You want to connect OpenClaw to a custom WebSocket server
  - You are configuring the WebSocket channel
title: WebSocket
---

# WebSocket Channel

The WebSocket channel lets you connect OpenClaw to your own WebSocket server, turning any WebSocket-capable client into a chat surface. Users send text messages through your WebSocket server, and OpenClaw replies through the same connection.

**Status:** production-ready for direct messages.

---

## Quick start

<Steps>
  <Step title="Add channel config">
  ```yaml
  channels:
    websocket:
      wsUrl: "ws://host.docker.internal:3000/ws"
      enabled: true
  ```
  </Step>

  <Step title="Restart the gateway">
  ```bash
  openclaw gateway restart
  ```
  The gateway connects to `wsUrl` on startup and stays connected with automatic reconnection.
  </Step>
</Steps>

---

## Configuration reference

```yaml
channels:
  websocket:
    wsUrl: "ws://host.docker.internal:3000/ws" # required
    enabled: true # default: true
    token: "optional-auth-token" # optional
    dmPolicy: "open" # "open" | "pairing" | "allowlist"
    allowFrom: # only when dmPolicy: "allowlist"
      - "alice"
      - "bob"
```

| Field       | Type     | Default  | Description                                                   |
| ----------- | -------- | -------- | ------------------------------------------------------------- |
| `wsUrl`     | string   | —        | WebSocket server URL (`ws://` or `wss://`)                    |
| `enabled`   | boolean  | `true`   | Enable/disable the channel                                    |
| `token`     | string   | —        | Auth token sent on connect as `{"type":"auth","token":"..."}` |
| `dmPolicy`  | string   | `"open"` | DM access policy                                              |
| `allowFrom` | string[] | —        | Allowed user IDs (when `dmPolicy: "allowlist"`)               |

### Environment variables

You can also configure via environment variables instead of the config file:

```bash
export WEBSOCKET_URL="ws://host.docker.internal:3000/ws"
export WEBSOCKET_TOKEN="your-token"
```

---

## Wire protocol

The channel communicates with your WebSocket server using simple JSON messages.

### Inbound (server → OpenClaw)

Your server sends a JSON object for each user message:

```json
{
  "userId": "alice",
  "userName": "Alice",
  "text": "帮我查一下天气"
}
```

| Field      | Type   | Required | Description                           |
| ---------- | ------ | -------- | ------------------------------------- |
| `userId`   | string | yes      | Unique user identifier                |
| `text`     | string | yes      | Message content                       |
| `userName` | string | no       | Display name (falls back to `userId`) |

### Outbound (OpenClaw → server)

OpenClaw sends replies as JSON objects:

```json
{
  "type": "text",
  "text": "今天晴天，温度 25°C",
  "messageId": "user1"
}
```

| Field       | Type     | Description                             |
| ----------- | -------- | --------------------------------------- |
| `type`      | `"text"` | Message type identifier                 |
| `text`      | string   | Reply content                           |
| `messageId` | string   | The `userId` this reply is addressed to |

### Auth (optional)

If a `token` is configured, the channel sends an auth message immediately after connecting:

```json
{ "type": "auth", "token": "your-token" }
```

Your server can validate this token and close the connection if authentication fails.

---

## Access control

### DM policy

Configure `dmPolicy` to control which users can chat:

| Policy      | Behavior                                              |
| ----------- | ----------------------------------------------------- |
| `open`      | All connected users can send messages                 |
| `allowlist` | Only users listed in `allowFrom` can chat             |
| `pairing`   | Unknown users receive a pairing code; approve via CLI |

**Approve a pairing request:**

```bash
openclaw channels pairing approve --channel websocket --user <userId>
```

---

## How it works

1. Gateway starts → connects to `wsUrl`
2. User sends message via your WebSocket server → plugin receives it
3. Plugin resolves the agent session, builds the inbound context, dispatches to the agent
4. Agent processes the message and generates a reply
5. Reply is sent back through the same WebSocket connection

Each user gets an independent DM session keyed by `userId`, so conversations are isolated.

### Reconnection

On disconnect, the plugin retries with exponential backoff:

- 1s → 2s → 4s → 8s → ... → 30s max
- Reconnection continues indefinitely until the gateway stops

### Health check

```bash
openclaw channels status --probe
```

---

## Example: testing with a local server

Use this minimal Node.js server to test:

```js
import { WebSocketServer } from "ws";

const wss = new WebSocketServer({ port: 3000, path: "/ws" });

wss.on("connection", (ws) => {
  console.log("OpenClaw connected");

  // Simulate a user message
  setTimeout(() => {
    ws.send(
      JSON.stringify({
        userId: "testuser",
        userName: "Tester",
        text: "你好，帮我查一下时间",
      }),
    );
  }, 1000);

  // Log replies
  ws.on("message", (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.type === "text") {
      console.log("OpenClaw reply:", msg.text);
    }
  });
});

console.log("Test server on ws://localhost:3000/ws");
```

```bash
# Terminal 1: start the test server
node test-server.js

# Terminal 2: start OpenClaw gateway
openclaw gateway run
```
