import { defineSetupPluginEntry } from "openclaw/plugin-sdk/channel-core";
import { websocketPlugin } from "./src/channel.js";

export default defineSetupPluginEntry(websocketPlugin);
