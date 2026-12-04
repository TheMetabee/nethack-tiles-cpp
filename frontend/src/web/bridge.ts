/**
 * Stands in for the C++ backend in a plain browser.
 *
 * `lib/backend.ts` talks to whatever binds `window.__nh_invoke` and hears back
 * through `window.__nh_emit`. This binds the first and calls the second, with
 * the game on the far side of ttyd's WebSocket in place of SSH, so the
 * terminal and overlay code run unchanged.
 *
 * ttyd's protocol: subprotocol `tty` on `/ws`. The client opens with JSON
 * `{AuthToken, columns, rows}`. After that the first byte of a message is its
 * type: `0` is input (client) or output (server), `1` from the client is a
 * resize.
 */

import { EVENTS } from "../lib/backend";
import type { Status } from "../lib/protocol";
import { Demuxer } from "./demux";

const INPUT = "0";
const RESIZE = "1";
const OUTPUT = "0".charCodeAt(0);

/** How long to wait for the terminal to report its size before connecting. */
const SIZE_WAIT_MS = 1500;

interface Size {
  cols: number;
  rows: number;
}

const encoder = new TextEncoder();

let socket: WebSocket | null = null;
let size: Size | null = null;
let sizeKnown: (() => void) | null = null;
/** Raised by every connect and disconnect, to drop a superseded attempt. */
let generation = 0;

const emit = (event: string, payload: unknown) =>
  window.__nh_emit?.(event, payload);
const status = (value: Status) => emit(EVENTS.status, value);

/** A path next to the page, so that a reverse proxy can serve it anywhere. */
function endpoint(name: string): URL {
  return new URL(name, window.location.href);
}

function send(type: string, payload: Uint8Array): void {
  if (socket?.readyState !== WebSocket.OPEN) return;
  const message = new Uint8Array(payload.length + 1);
  message[0] = type.charCodeAt(0);
  message.set(payload, 1);
  socket.send(message);
}

async function authToken(): Promise<string> {
  const response = await fetch(endpoint("token"));
  if (!response.ok) throw new Error(`token request: ${response.status}`);
  return ((await response.json()) as { token?: string }).token ?? "";
}

function disconnect(): void {
  generation++;
  socket?.close();
  socket = null;
  size = null;
  sizeKnown?.();
  sizeKnown = null;
}

async function connect(): Promise<void> {
  disconnect();
  const mine = generation;
  status({ state: "connecting", message: "the game" });

  // The game should start at the right size: a resize just after the start
  // sends a SIGWINCH, which NetHack 5.0 does not always survive.
  await new Promise<void>((resolve) => {
    sizeKnown = resolve;
    window.setTimeout(resolve, SIZE_WAIT_MS);
  });
  const token = await authToken();
  if (mine !== generation) return;

  const url = endpoint("ws");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(url, ["tty"]);
  ws.binaryType = "arraybuffer";
  socket = ws;

  const demuxer = new Demuxer();
  let announcedTiles = false;

  ws.onopen = () => {
    const start = size ?? { cols: 80, rows: 24 };
    ws.send(
      encoder.encode(
        JSON.stringify({
          AuthToken: token,
          columns: start.cols,
          rows: start.rows,
        }),
      ),
    );
    status({ state: "connected", message: "the game" });
  };

  ws.onmessage = (message: MessageEvent<ArrayBuffer>) => {
    if (mine !== generation) return;
    const data = new Uint8Array(message.data);
    // Window titles and preferences are for ttyd's own page.
    if (data[0] !== OUTPUT) return;
    const items = demuxer.feed(data.subarray(1));
    if (items.length) emit(EVENTS.stream, items);
    if (!announcedTiles && demuxer.sawTileData) {
      announcedTiles = true;
      emit(EVENTS.tiledataSeen, null);
    }
  };

  ws.onclose = () => {
    if (mine !== generation) return;
    socket = null;
    status({ state: "closed", message: null });
  };
}

async function invoke(command: string, argsJson: string): Promise<unknown> {
  const args = JSON.parse(argsJson) as Record<string, unknown>;
  switch (command) {
    case "session_connect":
      void connect().catch((error) => {
        status({ state: "closed", message: String(error) });
      });
      return null;
    case "session_write":
      send(INPUT, encoder.encode(args.data as string));
      return null;
    case "session_write_bytes":
      send(INPUT, Uint8Array.from(args.bytes as number[]));
      return null;
    case "session_resize": {
      size = { cols: args.cols as number, rows: args.rows as number };
      sizeKnown?.();
      sizeKnown = null;
      send(
        RESIZE,
        encoder.encode(
          JSON.stringify({ columns: size.cols, rows: size.rows }),
        ),
      );
      return null;
    }
    case "session_disconnect":
      disconnect();
      return null;
    case "log_frontend_error":
      console.error(args.message);
      return null;
    default:
      throw new Error(`${command} is not available in the web version`);
  }
}

export function installWebBridge(): void {
  window.__nh_invoke = invoke;
}
