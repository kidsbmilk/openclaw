import { Type } from "@sinclair/typebox";
import { createChatChannelPlugin } from "openclaw/plugin-sdk/channel-core";
import { DEFAULT_ACCOUNT_ID, normalizeAccountId } from "openclaw/plugin-sdk/routing";
import { monitorWebsocketChannel } from "./monitor.js";
import { getWebsocketRuntime } from "./runtime.js";
import { clearWebsocketSender, sendWebsocketMessage } from "./send.js";
import type { ResolvedWebsocketAccount, WebsocketChannelConfig } from "./types.js";

const CHANNEL_ID = "websocket";

function readChannelConfig(cfg: Record<string, unknown>): WebsocketChannelConfig {
  const ch = (cfg?.channels as Record<string, unknown> | undefined)?.[CHANNEL_ID] as
    | Record<string, unknown>
    | undefined;
  return {
    enabled: ch?.enabled !== false,
    wsUrl: typeof ch?.wsUrl === "string" ? ch.wsUrl : undefined,
    token: typeof ch?.token === "string" ? ch.token : undefined,
    dmPolicy:
      typeof ch?.dmPolicy === "string"
        ? (ch.dmPolicy as WebsocketChannelConfig["dmPolicy"])
        : "open",
    allowFrom: Array.isArray(ch?.allowFrom)
      ? ch.allowFrom.filter((e): e is string => typeof e === "string")
      : [],
  };
}

function resolveAccount(
  cfg: Record<string, unknown>,
  accountId?: string | null,
): ResolvedWebsocketAccount {
  const ch = readChannelConfig(cfg);
  return {
    accountId: normalizeAccountId(accountId),
    wsUrl: ch.wsUrl ?? "",
    token: ch.token,
    enabled: ch.enabled ?? true,
    dmPolicy: ch.dmPolicy ?? "open",
    allowFrom: ch.allowFrom ?? [],
  };
}

export const websocketPlugin = createChatChannelPlugin<ResolvedWebsocketAccount>({
  base: {
    id: CHANNEL_ID,
    meta: {
      id: CHANNEL_ID,
      label: "WebSocket",
      selectionLabel: "WebSocket (plugin)",
      docsPath: "/channels/websocket",
      docsLabel: "websocket",
      blurb: "Custom WebSocket channel for connecting to your own server.",
    },
    capabilities: {
      chatTypes: ["direct"],
      media: false,
      threads: false,
    },
    reload: {
      configPrefixes: [`channels.${CHANNEL_ID}`],
    },
    configSchema: {
      schema: Type.Object({
        enabled: Type.Optional(Type.Boolean()),
        wsUrl: Type.Optional(Type.String()),
        token: Type.Optional(Type.String()),
        dmPolicy: Type.Optional(
          Type.Unsafe<"open" | "pairing" | "allowlist">({
            type: "string",
            enum: ["open", "pairing", "allowlist"],
          }),
        ),
        allowFrom: Type.Optional(Type.Array(Type.String())),
      }) as unknown as Record<string, unknown>,
    },
    config: {
      listAccountIds(cfg) {
        const account = resolveAccount(cfg);
        return account.wsUrl ? [account.accountId] : [];
      },
      resolveAccount(cfg, accountId) {
        return resolveAccount(cfg, accountId);
      },
      isConfigured(account) {
        return Boolean(account.wsUrl);
      },
      describeAccount(account) {
        return {
          accountId: account.accountId,
          enabled: account.enabled,
          configured: Boolean(account.wsUrl),
          tokenStatus: account.wsUrl ? ("available" as const) : ("missing" as const),
        };
      },
      defaultAccountId() {
        return DEFAULT_ACCOUNT_ID;
      },
    },
    setup: {
      applyAccountConfig: ({ cfg }) => cfg,
    },
    gateway: {
      startAccount: async (ctx) => {
        const account = resolveAccount(ctx.cfg, ctx.accountId);
        const runtime = getWebsocketRuntime();
        await monitorWebsocketChannel({
          account,
          runtime,
          abortSignal: ctx.abortSignal,
          log: ctx.runtime.log,
          error: ctx.runtime.error,
        });
      },
      stopAccount: async () => {
        clearWebsocketSender();
      },
    },
  },
  security: {
    dm: {
      channelKey: CHANNEL_ID,
      resolvePolicy: (account: ResolvedWebsocketAccount) => account.dmPolicy,
      resolveAllowFrom: (account: ResolvedWebsocketAccount) => account.allowFrom,
      defaultPolicy: "open",
    },
  },
  threading: {
    topLevelReplyToMode: "first",
  },
  outbound: {
    deliveryMode: "direct",
    async sendText({ text, to }) {
      const userId = to.startsWith("user:") ? to.slice(5) : to;
      sendWebsocketMessage({ type: "text", text, messageId: userId });
      return { channel: CHANNEL_ID, messageId: `ws-${Date.now()}` };
    },
  },
});
