export type WebsocketChannelConfig = {
  enabled?: boolean;
  wsUrl?: string;
  token?: string;
  dmPolicy?: "open" | "pairing" | "allowlist";
  allowFrom?: string[];
};

export type ResolvedWebsocketAccount = {
  accountId: string;
  wsUrl: string;
  token?: string;
  enabled: boolean;
  dmPolicy: string;
  allowFrom: string[];
};

export type WebsocketInboundMessage = {
  userId?: string;
  userName?: string;
  text?: string;
};

export type WebsocketOutboundMessage = {
  type: "text";
  text: string;
  messageId?: string;
};
