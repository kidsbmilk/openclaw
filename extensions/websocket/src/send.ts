import type { WebsocketOutboundMessage } from "./types.js";

let sendFn: ((msg: WebsocketOutboundMessage) => void) | null = null;

export function setWebsocketSender(sender: (msg: WebsocketOutboundMessage) => void): void {
  sendFn = sender;
}

export function clearWebsocketSender(): void {
  sendFn = null;
}

export function sendWebsocketMessage(msg: WebsocketOutboundMessage): boolean {
  if (!sendFn) {
    return false;
  }
  try {
    sendFn(msg);
    return true;
  } catch {
    return false;
  }
}
