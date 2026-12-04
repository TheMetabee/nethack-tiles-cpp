/**
 * Splits a NetHack tty stream into terminal bytes and `vt_tiledata` events,
 * for the web build, which has no C++ backend to do it.
 *
 * A port of `src/core/demux.cpp` and of the 5.0 half of `src/core/glyph.cpp`.
 * Keep them in step: the rest of the page cannot tell which one fed it.
 *
 * NetHack writes every tile code as `ESC [ 1 ; <sub> [ ; <c> [ ; <d> ] ] z`.
 * Any other sequence passes through unchanged, and items come out in the order
 * NetHack produced them.
 */

import type { GlyphFlags, StreamItem, TileEvent } from "../lib/protocol";

const ESC = 0x1b;
/** Longest CSI sequence held before it is flushed as text. */
const MAX_CSI_LEN = 64;
/** Longest OSC payload before its terminator is taken as lost. */
const MAX_OSC_LEN = 512;

type State = "ground" | "esc" | "csi" | "escIntermediate" | "osc" | "oscEsc";

/** Decodes the `MG_*` bits of NetHack 5.0. 3.6 lays them out differently. */
export function decodeFlagsV50(raw: number): GlyphFlags {
  const has = (bit: number) => (raw & bit) !== 0;
  return {
    hero: has(0x0001),
    corpse: has(0x0002),
    invisible: has(0x0004),
    detected: has(0x0008),
    pet: has(0x0010),
    ridden: has(0x0020),
    statue: has(0x0040),
    objpile: has(0x0080),
    bwLava: has(0x0100),
    nothing: has(0x0400),
    unexplored: has(0x0800),
    female: has(0x2000),
  };
}

/** True for bytes a terminal draws into a cell. */
const prints = (b: number) => (b >= 0x20 && b < 0x7f) || b >= 0x80;

export class Demuxer {
  private state: State = "ground";
  private csi = "";
  /** One char per byte, as the C++ backend sends it. */
  private text = "";
  private textPrints = false;
  private oscLen = 0;
  private sawTiles = false;

  /** True once a tile code was decoded. */
  get sawTileData(): boolean {
    return this.sawTiles;
  }

  /** Feeds one chunk. A sequence split across chunks is held until complete. */
  feed(bytes: Uint8Array): StreamItem[] {
    const out: StreamItem[] = [];
    for (const b of bytes) {
      const c = String.fromCharCode(b);
      switch (this.state) {
        case "ground":
          if (b === ESC) this.state = "esc";
          else this.push(c, prints(b), out);
          break;

        case "esc":
          if (c === "[") {
            this.csi = "";
            this.state = "csi";
          } else if (c === "]") {
            this.push("\x1b]", false, out);
            this.oscLen = 0;
            this.state = "osc";
          } else if (b === ESC) {
            // ESC ESC: the first is literal; stay armed for the second.
            this.push(c, false, out);
          } else if (b >= 0x20 && b <= 0x2f) {
            // An intermediate byte means one more follows, as in ESC ( B.
            this.push("\x1b" + c, false, out);
            this.state = "escIntermediate";
          } else {
            this.push("\x1b" + c, false, out);
            this.state = "ground";
          }
          break;

        case "escIntermediate":
          this.push(c, false, out);
          if (!(b >= 0x20 && b <= 0x2f)) this.state = "ground";
          break;

        case "osc":
          this.push(c, false, out);
          this.oscLen++;
          if (b === 0x07) this.state = "ground";
          else if (b === ESC) this.state = "oscEsc";
          // A lost terminator must not turn the session into one long title.
          else if (this.oscLen > MAX_OSC_LEN) this.state = "ground";
          break;

        case "oscEsc":
          this.push(c, false, out);
          this.state = c === "\\" ? "ground" : "osc";
          break;

        case "csi":
          if (this.csi.length >= MAX_CSI_LEN) {
            this.push("\x1b[", false, out);
            this.push(this.csi, false, out);
            this.push(c, false, out);
            this.csi = "";
            this.state = "ground";
            break;
          }
          this.csi += c;
          if (b >= 0x40 && b <= 0x7e) {
            this.finishCsi(this.csi, out);
            this.csi = "";
            this.state = "ground";
          }
          break;
      }
    }
    this.flush(out);
    return out;
  }

  private finishCsi(csi: string, out: StreamItem[]): void {
    const params = csi
      .slice(0, -1)
      .split(";")
      .map((part) => (/^-?\d+$/.test(part) ? Number(part) : null));

    if (!csi.endsWith("z") || params[0] !== 1) {
      this.push("\x1b[", false, out);
      this.push(csi, false, out);
      return;
    }

    this.sawTiles = true;
    const param = (i: number) => params[i] ?? null;
    let event: TileEvent | null = null;
    switch (param(1)) {
      case 0: {
        const tile = param(2);
        if (tile !== null) {
          const rawFlags = Math.max(0, param(3) ?? 0);
          event = {
            kind: "glyphStart",
            tile: Math.max(0, tile),
            flags: decodeFlagsV50(rawFlags),
            rawFlags,
          };
        }
        break;
      }
      case 1:
        event = { kind: "glyphEnd" };
        break;
      case 2:
        event = { kind: "selectWindow", winid: param(2) };
        break;
      case 3:
        event = { kind: "frameSync" };
        break;
      case 4:
        event = { kind: "sound", id: param(2) };
        break;
      // An unknown subcode is consumed so that it never reaches the terminal.
    }
    if (event) {
      this.flush(out);
      out.push({ type: "event", event });
    }
  }

  private push(bytes: string, printing: boolean, out: StreamItem[]): void {
    if (this.text && this.textPrints !== printing) this.flush(out);
    this.textPrints = printing;
    this.text += bytes;
  }

  private flush(out: StreamItem[]): void {
    if (!this.text) return;
    out.push({ type: "text", bytes: this.text, prints: this.textPrints });
    this.text = "";
  }
}
