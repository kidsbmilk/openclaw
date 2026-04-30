import { createPluginRuntimeStore } from "openclaw/plugin-sdk/runtime-store";
import type { PluginRuntime } from "openclaw/plugin-sdk/runtime-store";

const { setRuntime: setWebsocketRuntime, getRuntime: getWebsocketRuntime } =
  createPluginRuntimeStore<PluginRuntime>({
    pluginId: "websocket",
    errorMessage: "WebSocket runtime not initialized",
  });

export { getWebsocketRuntime, setWebsocketRuntime };
