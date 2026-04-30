import { defineChannelPluginEntry } from "openclaw/plugin-sdk/channel-core";
import type { PluginRuntime } from "openclaw/plugin-sdk/core";
import { websocketPlugin } from "./src/channel.js";
import { setWebsocketRuntime } from "./src/runtime.js";

export default defineChannelPluginEntry({
  id: "websocket",
  name: "WebSocket",
  description: "Custom WebSocket channel for connecting to your own server.",
  plugin: websocketPlugin,
  setRuntime(runtime: PluginRuntime) {
    setWebsocketRuntime(runtime);
  },
});
