import { describe, expect, it } from "vitest";

import type { StreamItem } from "../lib/protocol";
import { decodeFlagsV50, Demuxer } from "./demux";

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

/** A compact form of the items, to compare in one line each. */
const show = (items: StreamItem[]) =>
  items.map((item) => {
    if (item.type === "text") {
      return `${item.prints ? "text" : "ctrl"}:${item.bytes}`;
    }
    const e = item.event;
    return e.kind === "glyphStart" ? `start:${e.tile}:${e.rawFlags}` : e.kind;
  });

describe("Demuxer", () => {
  it("separates a glyph from the codes around it", () => {
    const demux = new Demuxer();
    expect(show(demux.feed(bytes("\x1b[1;0;697;1z@\x1b[1;1z")))).toEqual([
      "start:697:1",
      "text:@",
      "glyphEnd",
    ]);
    expect(demux.sawTileData).toBe(true);
  });

  it("passes other sequences through, including SGR that starts with 1", () => {
    const demux = new Demuxer();
    expect(show(demux.feed(bytes("\x1b[1;31m\x1b(Bd")))).toEqual([
      "ctrl:\x1b[1;31m\x1b(B",
      "text:d",
    ]);
    expect(demux.sawTileData).toBe(false);
  });

  it("holds a code split across chunks", () => {
    const demux = new Demuxer();
    expect(show(demux.feed(bytes("a\x1b[1;0;12")))).toEqual(["text:a"]);
    expect(show(demux.feed(bytes("91;0z.")))).toEqual([
      "start:1291:0",
      "text:.",
    ]);
  });

  it("keeps bytes above 0x7f one character each", () => {
    expect(show(new Demuxer().feed(Uint8Array.of(0xcd, 0xfa)))).toEqual([
      "text:\xcd\xfa",
    ]);
  });

  it("reads the window, frame and sound codes", () => {
    const items = new Demuxer().feed(
      bytes("\x1b[1;2;3z\x1b[1;2z\x1b[1;3z\x1b[1;4;7z\x1b[1;9z"),
    );
    expect(items).toEqual([
      { type: "event", event: { kind: "selectWindow", winid: 3 } },
      { type: "event", event: { kind: "selectWindow", winid: null } },
      { type: "event", event: { kind: "frameSync" } },
      { type: "event", event: { kind: "sound", id: 7 } },
    ]);
  });

  it("gives up on a runaway sequence", () => {
    const long = "\x1b[" + "1".repeat(70);
    const shown = show(new Demuxer().feed(bytes(long))).join("");
    expect(shown).toContain("ctrl:\x1b[");
  });
});

describe("decodeFlagsV50", () => {
  it("reads the 5.0 bit layout", () => {
    const flags = decodeFlagsV50(0x0001 | 0x0010 | 0x0800);
    expect(flags.hero).toBe(true);
    expect(flags.pet).toBe(true);
    expect(flags.unexplored).toBe(true);
    expect(flags.corpse).toBe(false);
  });
});
