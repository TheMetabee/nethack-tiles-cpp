import { useEffect, useState } from "react";
import notices from "virtual:notices";

import manifestJson from "../../../assets/tiles/vanilla-5.0.0-16.json";
import sheetUrl from "../../../assets/tiles/vanilla-5.0.0-16.png";
import { DisplayControls } from "../components/DisplayControls";
import { GameTerminal } from "../components/GameTerminal";
import { onStatus, sessionConnect, sessionDisconnect } from "../lib/backend";
import type {
  DisplaySettings,
  Profile,
  Status,
  TilesetManifest,
  TilesetPayload,
} from "../lib/protocol";
import { fitDisplay } from "./fit";
import { Licenses } from "./Licenses";

/** The one sheet the web version offers: the server runs NetHack 5.0. */
const TILESET: TilesetPayload = {
  manifest: manifestJson as TilesetManifest,
  dataUrl: sheetUrl,
};

const SETTINGS_KEY = "nh-web-settings";

interface Settings {
  tiles: boolean;
  /** Size the font to the window, in place of the sliders. */
  fit: boolean;
  display: DisplaySettings;
}

const DEFAULTS: Settings = {
  tiles: true,
  fit: true,
  display: {
    fontFamily: "Consolas, DejaVu Sans Mono, Menlo, monospace",
    fontSize: 16,
    lineHeight: 1,
    letterSpacing: 6,
    pixelPerfect: false,
  },
};

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
    return {
      ...DEFAULTS,
      ...saved,
      display: { ...DEFAULTS.display, ...saved.display },
    };
  } catch {
    return DEFAULTS;
  }
}

const windowSize = () => ({
  width: window.innerWidth,
  height: window.innerHeight,
});

export default function WebApp() {
  const [settings, setSettings] = useState(loadSettings);
  const [area, setArea] = useState(windowSize);
  const [session, setSession] = useState(0);
  const [status, setStatus] = useState<Status | null>(null);
  const [showDisplay, setShowDisplay] = useState(false);
  const [showLicenses, setShowLicenses] = useState(false);
  const [mismatch, setMismatch] = useState<number | null>(null);

  useEffect(() => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    const onResize = () => setArea(windowSize());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const unlisten = onStatus(setStatus);
    return () => void unlisten.then((un) => un());
  }, []);

  // Runs after GameTerminal's own effect, so the terminal is already listening
  // when the first output arrives.
  useEffect(() => {
    setStatus(null);
    void sessionConnect("web", 80, 24);
    return () => void sessionDisconnect();
  }, [session]);

  const display = settings.fit
    ? { ...settings.display, ...fitDisplay(area.width, area.height) }
    : settings.display;

  const profile: Profile = {
    id: "web",
    name: "web",
    transport: "ssh",
    command: "",
    host: "",
    port: 22,
    sshUser: "",
    gameUser: "",
    version: "v50",
    tilesetId: TILESET.manifest.id,
    scale: 1,
    stateLogEnabled: false,
    stateLogDirectory: "",
    ...display,
  };

  const closed = status?.state === "closed";

  return (
    <div className="app app--playing">
      <header className="play-bar">
        <span className="play-bar__where">NetHack</span>
        <span className="play-bar__status">
          {closed
            ? `Disconnected${status.message ? `: ${status.message}` : ""}`
            : ""}
        </span>
        {closed && (
          <button onClick={() => setSession((n) => n + 1)}>Reconnect</button>
        )}
        <label className="play-bar__toggle">
          <input
            type="checkbox"
            checked={settings.tiles}
            onChange={(e) =>
              setSettings({ ...settings, tiles: e.target.checked })
            }
          />
          Tiles
        </label>
        <label className="play-bar__toggle">
          <input
            type="checkbox"
            checked={settings.fit}
            // Leaving fit mode keeps the size on screen as the starting point.
            onChange={(e) =>
              setSettings({ ...settings, fit: e.target.checked, display })
            }
          />
          Fit to window
        </label>
        <button
          onClick={() => setShowDisplay((open) => !open)}
          aria-pressed={showDisplay}
        >
          Display
        </button>
        <button
          onClick={() => setShowLicenses((open) => !open)}
          aria-pressed={showLicenses}
        >
          Licenses
        </button>
      </header>

      {mismatch !== null && (
        <p className="banner banner--error">
          <span className="banner__text">
            These tiles do not match the server: it asked for tile {mismatch}.
          </span>
        </p>
      )}

      {showLicenses && (
        <Licenses text={notices} onClose={() => setShowLicenses(false)} />
      )}

      <div className="play-area">
        <GameTerminal
          key={session}
          profile={profile}
          tileset={TILESET}
          tilesEnabled={settings.tiles}
          onSheetMismatch={setMismatch}
        />
        {showDisplay && (
          <DisplayControls
            settings={display}
            // Touching a control takes over from fit mode.
            onChange={(next) =>
              setSettings({ ...settings, fit: false, display: next })
            }
            onClose={() => setShowDisplay(false)}
          />
        )}
      </div>
    </div>
  );
}
