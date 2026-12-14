"use client";
// Receives text shared from the Claude app (Android share sheet) and hands it to the script screen.
import { useEffect } from "react";

export default function SharePage() {
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const text = [p.get("title"), p.get("text"), p.get("url")].filter(Boolean).join("\n\n");
    if (text) localStorage.setItem("telepro.script", text);
    window.location.replace("/");
  }, []);
  return <main className="screen center"><p>Opening your script…</p></main>;
}
