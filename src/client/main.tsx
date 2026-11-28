import { render } from "preact";
import { App as KonstaApp } from "konsta/react";
import { App } from "./app";
import { watchTheme } from "@/lib/theme";
import "./styles.css";

// Light or dark: follow the choice in Settings, and the device when the choice is Auto.
watchTheme();

// Konsta UI gives the phone look (iOS theme). Its dark colors use the same switch as the rest of the app.
render(
  <KonstaApp theme="ios" dark safeAreas={false}>
    <App />
  </KonstaApp>,
  document.getElementById("app")!,
);
