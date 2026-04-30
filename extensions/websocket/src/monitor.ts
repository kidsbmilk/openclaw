import { formatInboundFromLabel, logInboundDrop } from "openclaw/plugin-sdk/channel-inbound";
import { createChannelReplyPipeline } from "openclaw/plugin-sdk/channel-reply-pipeline";
import type { ReplyPayload } from "openclaw/plugin-sdk/reply-runtime";
import WebSocket from "ws";
import { getWebsocketRuntime } from "./runtime.js";
import { clearWebsocketSender, sendWebsocketMessage, setWebsocketSender } from "./send.js";
import type {
  ResolvedWebsocketAccount,
  WebsocketInboundMessage,
  WebsocketOutboundMessage,
} from "./types.js";

const MAX_RECONNECT_DELAY_MS = 30_000;
const INITIAL_RECONNECT_DELAY_MS = 1_000;

type Logger = (...args: unknown[]) => void;

function reconnectDelay(attempt: number): number {
  const base = INITIAL_RECONNECT_DELAY_MS * Math.pow(2, attempt);
  const jitter = Math.random() * 1000;
  return Math.min(base + jitter, MAX_RECONNECT_DELAY_MS);
}

function parseInbound(data: WebSocket.RawData): WebsocketInboundMessage | null {
  try {
    const raw =
      typeof data === "string" ? data : Buffer.isBuffer(data) ? data.toString("utf8") : "";
    if (!raw) {
      return null;
    }
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== "object") {
      return null;
    }
    return {
      userId: typeof obj.userId === "string" ? obj.userId : undefined,
      userName: typeof obj.userName === "string" ? obj.userName : undefined,
      text: typeof obj.text === "string" ? obj.text : undefined,
    };
  } catch {
    return null;
  }
}

export async function monitorWebsocketChannel(params: {
  account: ResolvedWebsocketAccount;
  runtime: ReturnType<typeof getWebsocketRuntime>;
  abortSignal: AbortSignal;
  log: Logger;
  error: Logger;
}): Promise<void> {
  const { account, runtime, abortSignal, log, error } = params;
  const { wsUrl, token, dmPolicy, allowFrom } = account;
  const noopLog = () => {};

  let attempt = 0;

  const connect = (): Promise<void> => {
    return new Promise<void>((resolve, reject) => {
      if (abortSignal.aborted) {
        resolve();
        return;
      }

      const ws = new WebSocket(wsUrl);
      let opened = false;

      const cleanup = () => {
        clearWebsocketSender();
        ws.removeAllListeners();
      };

      ws.on("open", () => {
        opened = true;
        attempt = 0;

        if (token) {
          ws.send(JSON.stringify({ type: "auth", token }));
        }

        setWebsocketSender((msg) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(msg));
          }
        });

        log(`websocket connected to ${wsUrl}`);
      });

      ws.on("message", async (data: WebSocket.RawData) => {
        const msg = parseInbound(data);
        if (!msg?.text || !msg.userId) {
          return;
        }

        if (dmPolicy === "allowlist" && allowFrom.length > 0) {
          const allowed = allowFrom.some(
            (entry) => entry.toLowerCase() === msg.userId!.toLowerCase(),
          );
          if (!allowed) {
            logInboundDrop({
              log: noopLog,
              channel: "websocket",
              reason: "sender not in allowlist",
              target: msg.userId,
            });
            return;
          }
        }

        await handleInboundMessage({
          account,
          msg: msg as Required<Pick<WebsocketInboundMessage, "userId" | "text">> & {
            userName?: string;
          },
          runtime,
          log,
          error,
        });
      });

      ws.on("close", () => {
        cleanup();
        if (!opened) {
          reject(new Error("WebSocket closed before open"));
          return;
        }
        resolve();
      });

      ws.on("error", (err) => {
        cleanup();
        if (!opened) {
          reject(err);
          return;
        }
        error(`websocket error: ${String(err)}`);
        resolve();
      });

      abortSignal.addEventListener("abort", () => {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.terminate();
        }
      });
    });
  };

  while (!abortSignal.aborted) {
    try {
      await connect();
    } catch (err) {
      error(`websocket connect failed: ${String(err)}`);
    }

    if (abortSignal.aborted) {
      break;
    }

    const delay = reconnectDelay(attempt);
    attempt += 1;
    log(`websocket reconnecting in ${Math.round(delay / 1000)}s...`);

    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, delay);
      abortSignal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
}

async function handleInboundMessage(params: {
  account: ResolvedWebsocketAccount;
  msg: Required<Pick<WebsocketInboundMessage, "userId" | "text">> & {
    userName?: string;
  };
  runtime: ReturnType<typeof getWebsocketRuntime>;
  log: Logger;
  error: Logger;
}): Promise<void> {
  const { account, msg, runtime, error } = params;

  const cfg = runtime.config.loadConfig();
  const route = runtime.channel.routing.resolveAgentRoute({
    cfg,
    channel: "websocket",
    accountId: account.accountId,
    peer: { kind: "direct", id: msg.userId },
  });

  const sessionKey = route.sessionKey;
  const senderName = msg.userName || msg.userId;
  const fromLabel = formatInboundFromLabel({
    isGroup: false,
    directLabel: senderName,
    directId: msg.userId,
  });
  const to = `user:${msg.userId}`;
  const body = runtime.channel.reply.formatInboundEnvelope({
    channel: "WebSocket",
    from: fromLabel,
    body: msg.text,
    chatType: "direct",
    sender: { name: senderName, id: msg.userId },
  });

  const ctxPayload = runtime.channel.reply.finalizeInboundContext({
    Body: body,
    BodyForAgent: msg.text,
    RawBody: msg.text,
    CommandBody: msg.text,
    From: `websocket:${msg.userId}`,
    To: to,
    SessionKey: sessionKey,
    AccountId: account.accountId,
    ChatType: "direct" as const,
    ConversationLabel: fromLabel,
    SenderName: senderName,
    SenderId: msg.userId,
    Provider: "websocket" as const,
    Surface: "websocket" as const,
  });

  const preview = msg.text.replace(/\s+/g, " ").slice(0, 160);
  runtime.system.enqueueSystemEvent(`WebSocket DM from ${senderName}: ${preview}`, {
    sessionKey,
    contextKey: `websocket:dm:${msg.userId}:${Date.now()}`,
  });

  const { onModelSelected, ...replyPipeline } = createChannelReplyPipeline({
    cfg,
    agentId: route.agentId,
    channel: "websocket",
    accountId: account.accountId,
  });

  const { dispatcher, replyOptions, markDispatchIdle } =
    runtime.channel.reply.createReplyDispatcherWithTyping({
      ...replyPipeline,
      deliver: async (payload: ReplyPayload) => {
        const text = payload.text;
        if (!text) {
          return;
        }
        sendWebsocketMessage({
          type: "text",
          text,
          messageId: payload.replyToId ?? undefined,
        } as WebsocketOutboundMessage);
      },
      onError: (err: unknown, info: { kind: string }) => {
        error(`websocket ${info.kind} reply failed: ${String(err)}`);
      },
    });

  await runtime.channel.reply.withReplyDispatcher({
    dispatcher,
    onSettled: () => markDispatchIdle(),
    run: () =>
      runtime.channel.reply.dispatchReplyFromConfig({
        ctx: ctxPayload,
        cfg,
        dispatcher,
        replyOptions: { ...replyOptions, onModelSelected },
      }),
  });
}
