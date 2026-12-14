"use client";
import { useState } from "react";
import { splitScript } from "../lib/script";

const SAMPLE = `G'day, I'm Dave from Northside Plumbing.
Most leaky taps cost you more than you think.
We fix them in under an hour, guaranteed.
Book online today and get ten percent off.`;

const CLAUDE_PROMPT = `Write me a 30 to 45 second script for a vertical social video.
Who I am: [your business and what you do]
Who it's for: [your customers]
The one thing I want them to do: [call to action]
Keep it plain and conversational, Australian English, one idea per sentence, short sentences, no hashtags or stage directions. Give me only the words I'll say.`;

export function ScriptStep({ script, setScript, onNext }: { script: string; setScript: (s: string) => void; onNext: () => void }) {
  const [showHelp, setShowHelp] = useState(false);
  const [copied, setCopied] = useState(false);
  const lines = splitScript(script);
  const words = lines.reduce((a, l) => a + l.norm.length, 0);
  const secs = Math.round((words / 150) * 60);

  return (
    <main className="screen">
      <header className="brand">
        <h1>Telepro</h1>
        <p className="tag">Write it, read it, post it.</p>
      </header>

      <label className="label" htmlFor="script">Your script</label>
      <textarea
        id="script"
        className="script-input"
        placeholder="Paste the script you wrote with Claude, ChatGPT or Gemini…"
        value={script}
        onChange={(e) => setScript(e.target.value)}
      />
      <p className="hint">
        {words ? `${lines.length} lines · ${words} words · about ${secs} seconds` : "One idea per sentence works best."}
        {!script && (
          <> · <button className="link" onClick={() => setScript(SAMPLE)}>Try a sample</button></>
        )}
      </p>

      <button className="link" onClick={() => setShowHelp((v) => !v)}>
        {showHelp ? "Hide" : "Need a script? Get one from Claude"}
      </button>
      {showHelp && (
        <div className="card">
          <p>Copy this into Claude, fill in the brackets, then paste the script back here. On Android you can also share Claude&apos;s reply straight to Telepro.</p>
          <pre className="prompt">{CLAUDE_PROMPT}</pre>
          <button
            className="btn secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(CLAUDE_PROMPT);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "Copied" : "Copy prompt"}
          </button>
        </div>
      )}

      <div className="spacer" />
      <button className="btn primary big" disabled={!lines.length} onClick={onNext}>
        Read it
      </button>
    </main>
  );
}
