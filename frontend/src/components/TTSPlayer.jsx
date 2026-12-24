import React, { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, Square, Volume2, AlertTriangle } from "lucide-react";

/**
 * Accessible AI Document Reading Assistant using browser Web Speech API (SpeechSynthesis).
 * Supports play/pause/resume/stop, adjustable speed, section or full-document reading,
 * live active-segment highlighting, and honest voice-availability fallback guidance.
 */
export default function TTSPlayer({ ttsData, title = "Audio Document Reader" }) {
  const [voices, setVoices] = useState([]);
  const [selectedSectionIdx, setSelectedSectionIdx] = useState("all");
  const [speed, setSpeed] = useState(1.0);
  const [status, setStatus] = useState("idle"); // idle | playing | paused
  const [activeSegmentId, setActiveSegmentId] = useState(null);
  const queueRef = useRef([]);
  const indexRef = useRef(0);
  const cancelledRef = useRef(false);

  const supported = typeof window !== "undefined" && "speechSynthesis" in window;

  useEffect(() => {
    if (!supported) return;
    const loadVoices = () => setVoices(window.speechSynthesis.getVoices() || []);
    loadVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", loadVoices);
      window.speechSynthesis.cancel();
    };
  }, [supported]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      if (supported) window.speechSynthesis.cancel();
    };
  }, [supported, ttsData]);

  const sections = ttsData?.sections || [];
  const targetLocale = ttsData?.tts_locale || "en-IN";
  const fallbackLocale = ttsData?.fallback_locale || "en-US";

  const matchedVoice = useMemo(() => {
    if (!voices.length) return null;
    const baseLang = targetLocale.split("-")[0].toLowerCase();
    return (
      voices.find((v) => v.lang?.toLowerCase() === targetLocale.toLowerCase()) ||
      voices.find((v) => v.lang?.toLowerCase() === fallbackLocale.toLowerCase()) ||
      voices.find((v) => v.lang?.toLowerCase().startsWith(baseLang)) ||
      null
    );
  }, [voices, targetLocale, fallbackLocale]);

  const activeSegments = useMemo(() => {
    if (selectedSectionIdx === "all") {
      return sections.flatMap((s) => s.segments.map((seg) => ({ ...seg, sectionLabel: s.label })));
    }
    const sec = sections[Number(selectedSectionIdx)];
    return sec ? sec.segments.map((seg) => ({ ...seg, sectionLabel: sec.label })) : [];
  }, [sections, selectedSectionIdx]);

  const stopReading = () => {
    cancelledRef.current = true;
    if (supported) window.speechSynthesis.cancel();
    setStatus("idle");
    setActiveSegmentId(null);
    indexRef.current = 0;
  };

  const speakNext = () => {
    if (cancelledRef.current) return;
    if (indexRef.current >= queueRef.current.length) {
      setStatus("idle");
      setActiveSegmentId(null);
      return;
    }
    const seg = queueRef.current[indexRef.current];
    setActiveSegmentId(seg.segment_id);

    const utter = new SpeechSynthesisUtterance(seg.text);
    utter.rate = speed;
    utter.lang = matchedVoice?.lang || targetLocale;
    if (matchedVoice) {
      utter.voice = matchedVoice;
    }
    utter.onend = () => {
      if (cancelledRef.current) return;
      indexRef.current += 1;
      speakNext();
    };
    utter.onerror = () => {
      if (cancelledRef.current) return;
      indexRef.current += 1;
      speakNext();
    };
    window.speechSynthesis.speak(utter);
  };

  const startReading = (startFromIndex = 0) => {
    if (!supported || !activeSegments.length) return;
    window.speechSynthesis.cancel();
    cancelledRef.current = false;
    queueRef.current = activeSegments;
    indexRef.current = startFromIndex;
    setStatus("playing");
    speakNext();
  };

  const pauseOrResume = () => {
    if (!supported) return;
    if (status === "playing") {
      window.speechSynthesis.pause();
      setStatus("paused");
    } else if (status === "paused") {
      window.speechSynthesis.resume();
      setStatus("playing");
    }
  };

  if (!ttsData) return null;

  return (
    <section
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      aria-label={title}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <Volume2 className="h-5 w-5 text-brand-600" aria-hidden="true" />
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <span className="text-xs text-slate-500">
            ({ttsData.language?.name || "Language"} · {targetLocale})
          </span>
        </div>
        <span className="text-xs text-slate-500">
          {activeSegments.length} segments · ~{Math.round(ttsData.estimated_total_seconds || 0)}s
        </span>
      </div>

      {!supported && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            Text-to-Speech is not supported in this browser. Try a modern browser such as Chrome or Edge, or read the highlighted text below directly.
          </p>
        </div>
      )}

      {supported && !matchedVoice && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900" role="status">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            No native voice for <strong>{ttsData.language?.name || targetLocale}</strong> ({targetLocale}) was found in this browser.{" "}
            {ttsData.fallback_guidance || "You can still play using the system default voice or follow the highlighted text."}
          </p>
        </div>
      )}

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3 pb-4 border-b border-slate-200">
        {status === "idle" ? (
          <button
            type="button"
            onClick={() => startReading(0)}
            disabled={!supported || !activeSegments.length}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Play
          </button>
        ) : (
          <button
            type="button"
            onClick={pauseOrResume}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {status === "playing" ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
            {status === "playing" ? "Pause" : "Resume"}
          </button>
        )}

        <button
          type="button"
          onClick={stopReading}
          disabled={status === "idle"}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Square className="h-4 w-4" aria-hidden="true" />
          Stop
        </button>

        <div className="flex items-center gap-2 ml-auto flex-wrap">
          <label htmlFor="tts-section-select" className="text-xs font-medium text-slate-600">
            Section:
          </label>
          <select
            id="tts-section-select"
            value={selectedSectionIdx}
            onChange={(e) => {
              stopReading();
              setSelectedSectionIdx(e.target.value);
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
          >
            <option value="all">Complete Document</option>
            {sections.map((sec, idx) => (
              <option key={`${sec.label}-${idx}`} value={String(idx)}>
                {sec.label}
              </option>
            ))}
          </select>

          <label htmlFor="tts-speed-range" className="text-xs font-medium text-slate-600 ml-2">
            Speed: {speed.toFixed(1)}×
          </label>
          <input
            id="tts-speed-range"
            type="range"
            min="0.6"
            max="1.8"
            step="0.1"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="w-24 accent-brand-600"
            aria-label="Speech speed"
          />
        </div>
      </div>

      {/* Clickable Highlighted Segments */}
      <div className="mt-4 max-h-80 overflow-y-auto space-y-2 pr-1" aria-label="Document reading text">
        {activeSegments.map((seg, idx) => {
          const isActive = activeSegmentId === seg.segment_id;
          return (
            <button
              key={seg.segment_id}
              type="button"
              onClick={() => startReading(idx)}
              className={`w-full text-left rounded-lg px-3 py-2 text-sm leading-relaxed transition-colors border ${
                isActive
                  ? "bg-amber-100 border-amber-400 text-slate-900 font-medium shadow-sm"
                  : "bg-slate-50 border-transparent text-slate-700 hover:bg-slate-100"
              }`}
              aria-current={isActive ? "true" : undefined}
            >
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mr-2">
                [{seg.sectionLabel}]
              </span>
              {seg.text}
            </button>
          );
        })}
        {activeSegments.length === 0 && (
          <p className="text-sm text-slate-500 italic">No readable text segments available.</p>
        )}
      </div>
    </section>
  );
}
