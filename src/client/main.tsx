import { render } from "preact";
import { App as KonstaApp } from "konsta/react";
import { App } from "./app";
import "./styles.css";

// Konsta UI gives the phone look (iOS theme). Its dark colors follow the device, like the rest of the app.
render(
  <KonstaApp theme="ios" dark safeAreas={false}>
    <App />
  </KonstaApp>,
  document.getElementById("app")!,
);
