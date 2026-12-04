/**
 * Entry point of the web version: the same terminal and tile overlay as the
 * desktop app, connected to a game served by ttyd.
 *
 * No StrictMode: its double mount in development would start two games.
 */
import ReactDOM from "react-dom/client";

import { ErrorBoundary } from "../components/ErrorBoundary";
import "../styles.css";
import "./web.css";
import { installWebBridge } from "./bridge";
import WebApp from "./WebApp";

installWebBridge();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <ErrorBoundary>
    <WebApp />
  </ErrorBoundary>,
);
