"use client";
import { useEffect, useState } from "react";
import { ScriptStep } from "../components/ScriptStep";
import { RecordStep, type Take } from "../components/RecordStep";
import { EditStep, type EditResult } from "../components/EditStep";
import { ExportStep } from "../components/ExportStep";
import type { EditPlan } from "../lib/align";
import type { Caption } from "../lib/captions";

type Step = "script" | "record" | "edit" | "export";
const KEY = "telepro.script";

export default function Home() {
  const [step, setStep] = useState<Step>("script");
  const [script, setScriptState] = useState("");
  const [take, setTake] = useState<Take | null>(null);
  const [analysis, setAnalysis] = useState<EditResult | null>(null);
  const [cut, setCut] = useState<{ plan: EditPlan; captions: Caption[] } | null>(null);

  useEffect(() => {
    // A script can arrive in the link (?script=...) from Claude, or from the share sheet.
    const p = new URLSearchParams(window.location.search);
    const fromLink = p.get("script");
    if (fromLink) {
      setScriptState(fromLink);
      localStorage.setItem(KEY, fromLink);
      window.history.replaceState(null, "", "/");
    } else setScriptState(localStorage.getItem(KEY) ?? "");
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  const setScript = (s: string) => { setScriptState(s); localStorage.setItem(KEY, s); };

  if (step === "record")
    return <RecordStep script={script} onBack={() => setStep("script")} onDone={(t) => { setTake(t); setAnalysis(null); setStep("edit"); }} />;
  if (step === "edit" && take)
    return (
      <EditStep
        script={script}
        take={take}
        cached={analysis}
        onAnalysed={setAnalysis}
        onRetake={() => setStep("record")}
        onExport={({ plan, captions }) => { setCut({ plan, captions }); setStep("export"); }}
      />
    );
  if (step === "export" && take && cut)
    return (
      <ExportStep
        script={script}
        take={take}
        plan={cut.plan}
        captions={cut.captions}
        onBack={() => setStep("edit")}
        onNew={() => { setTake(null); setAnalysis(null); setCut(null); setStep("script"); }}
      />
    );
  return <ScriptStep script={script} setScript={setScript} onNext={() => setStep("record")} />;
}
