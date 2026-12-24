import React, { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Square,
  Volume2,
  AlertTriangle,
  RotateCcw,
  Loader2,
  SkipForward,
  Radio,
} from "lucide-react";
import { synthesizeSpeech, getApiErrorMessage } from "../api/client";
import { Badge } from "./UI";

function formatClock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Accessible Voice-First Explanation Player powered by real backend neural MP3 audio
 * (edge-tts Microsoft Neural voices for Telugu, Hindi, Tamil, Kannada, Malayalam, English, etc.,
 * gTTS for Punjabi). NEVER silently uses an English voice for non-English text.
 */
export default function VoiceExplanationPlayer({
  sections = [],
  languageCode = "en",
  languageName = "English",
  ttsSupported = true,
  ttsVoice = "",
  ttsEngine = "",
  title = "Listen to Explanation",
  autoPlay = false,
}) {
  const [speed, setSpeed] = useState(1.0);
  const [status, setStatus] = useState("idle"); // idle | loading | playing | paused | error
  const [activeIdx, setActiveIdx] = useState(-1);
  const [errorMsg, setErrorMsg] = useState("");
  const [engineInfo, setEngineInfo] = useState(
    ttsVoice ? `${ttsVoice} (${ttsEngine || "neural"})` : ""
  );
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const audioRef = useRef(null);
  const cacheRef = useRef(new Map()); // key -> objectUrl
  const activeIdxRef = useRef(-1);
  const stopFlagRef = useRef(false);
  const sectionsRef = useRef(sections);
  const speedRef = useRef(speed);
  const langRef = useRef(languageCode);

  sectionsRef.current = sections;
  speedRef.current = speed;
  langRef.current = languageCode;

  // Cleanup audio & object URLs on unmount or when sections/language change
  useEffect(() => {
    stopFlagRef.current = true;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
    }
    setStatus("idle");
    setActiveIdx(-1);
    activeIdxRef.current = -1;
    setCurrentTime(0);
    setDuration(0);
    setErrorMsg("");
    setEngineInfo(ttsVoice ? `${ttsVoice} (${ttsEngine || "neural"})` : "");

    // Clear stale cached object URLs
    cacheRef.current.forEach((url) => URL.revokeObjectURL(url));
    cacheRef.current.clear();

    return () => {
      stopFlagRef.current = true;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
      }
      cacheRef.current.forEach((url) => URL.revokeObjectURL(url));
      cacheRef.current.clear();
    };
  }, [sections, languageCode, ttsVoice, ttsEngine]);

  const stopAll = () => {
    stopFlagRef.current = true;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setStatus("idle");
    setActiveIdx(-1);
    activeIdxRef.current = -1;
    setCurrentTime(0);
    setDuration(0);
  };

  const playSection = async (idx) => {
    const list = sectionsRef.current;
    if (!ttsSupported) {
      setErrorMsg(
        `Voice output is currently unavailable for ${languageName}. You can still read the translated text below.`
      );
      setStatus("error");
      return;
    }
    if (idx < 0 || idx >= list.length) {
      stopAll();
      return;
    }

    const sec = list[idx];
    const spoken = sec.spoken_text || sec.text || "";
    if (!spoken.trim()) {
      playSection(idx + 1);
      return;
    }

    stopFlagRef.current = false;
    activeIdxRef.current = idx;
    setActiveIdx(idx);
    setErrorMsg("");
    setCurrentTime(0);
    setDuration(0);
    setStatus("loading");

    try {
      const cacheKey = `${langRef.current}::${idx}::${spoken.slice(0, 120)}::${spoken.length}`;
      let audioUrl = cacheRef.current.get(cacheKey);

      if (!audioUrl) {
        // Synthesize at 1.0x and control rate cleanly via HTML5 playbackRate so speed changes are instant
        const res = await synthesizeSpeech({
          text: spoken,
          language: langRef.current,
          speed: 1.0,
        });
        if (!res.blob || res.blob.size === 0) {
          throw new Error("Empty audio returned by server.");
        }
        audioUrl = URL.createObjectURL(res.blob);
        cacheRef.current.set(cacheKey, audioUrl);
        if (res.voice) {
          setEngineInfo(`${res.voice} (${res.engine})`);
        }
      }

      if (stopFlagRef.current || activeIdxRef.current !== idx) return;

      const audio = audioRef.current;
      if (!audio) return;
      audio.src = audioUrl;
      audio.playbackRate = speedRef.current;
      await audio.play();
      setStatus("playing");
    } catch (err) {
      if (stopFlagRef.current) return;
      let msg = getApiErrorMessage(err, `Could not generate ${languageName} voice audio.`);
      // Decode JSON error blob when axios responseType is 'blob'
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.detail) msg = String(parsed.detail);
        } catch {
          // Keep default message
        }
      }
      setErrorMsg(msg);
      setStatus("error");
    }
  };

  useEffect(() => {
    if (autoPlay && sections.length > 0 && ttsSupported) {
      playSection(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlay, sections, languageCode]);

  const handleSpeedChange = (newSpeed) => {
    setSpeed(newSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = newSpeed;
    }
  };

  const handlePauseResume = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (status === "playing") {
      audio.pause();
      setStatus("paused");
    } else if (status === "paused") {
      try {
        await audio.play();
        setStatus("playing");
      } catch {
        setStatus("error");
      }
    }
  };

  const overallProgressPct = (() => {
    if (!sections.length || activeIdx < 0) return 0;
    const within = duration > 0 ? Math.min(1, currentTime / duration) : 0;
    return Math.min(100, Math.round(((activeIdx + within) / sections.length) * 100));
  })();

  if (!sections.length) return null;

  return (
    <section
      className="rounded-2xl border-2 border-teal-200 bg-gradient-to-br from-white via-white to-teal-50/40 p-5 sm:p-6 shadow-card"
      aria-label={title}
    >
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={() => {
          if (stopFlagRef.current) return;
          const next = activeIdxRef.current + 1;
          if (next < sectionsRef.current.length) {
            playSection(next);
          } else {
            stopAll();
          }
        }}
        onError={() => {
          if (!stopFlagRef.current && status === "playing") {
            setErrorMsg("Audio playback failed in this browser.");
            setStatus("error");
          }
        }}
        className="hidden"
      />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-navy-900 to-teal-600 text-white shadow-sm">
            <Volume2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-base font-bold text-navy-900">{title}</h3>
            <p className="text-xs text-slate-600">
              Language: <strong>{languageName}</strong>
              {engineInfo ? ` · Voice: ${engineInfo}` : ""}
            </p>
          </div>
        </div>
        <Badge
          variant={
            status === "playing"
              ? "teal"
              : status === "loading"
              ? "blue"
              : status === "paused"
              ? "amber"
              : status === "error"
              ? "red"
              : "slate"
          }
        >
          <Radio
            className={`h-3 w-3 mr-1 ${status === "playing" ? "animate-pulse" : ""}`}
            aria-hidden="true"
          />
          {status === "playing"
            ? "Speaking..."
            : status === "loading"
            ? "Generating Audio..."
            : status === "paused"
            ? "Paused"
            : status === "error"
            ? "Voice Error"
            : "Ready"}
        </Badge>
      </div>

      {/* Unsupported Language Alert (Never silently falls back to English!) */}
      {!ttsSupported && (
        <div
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950"
          role="alert"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
          <p>
            Voice output is not available for <strong>{languageName}</strong> yet. We never use an English voice for another language. Please read the translated text below, or pick another supported language (English, Telugu, Hindi, Tamil, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi, Urdu).
          </p>
        </div>
      )}

      {errorMsg && ttsSupported && (
        <div
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900"
          role="alert"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
          <p>{errorMsg}</p>
        </div>
      )}

      {/* Progress Bar */}
      <div className="mb-4 space-y-1">
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80"
          role="progressbar"
          aria-valuenow={overallProgressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Audio playback progress"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-navy-900 to-teal-500 transition-all duration-200"
            style={{ width: `${overallProgressPct}%` }}
          />
        </div>
        <div className="flex justify-between text-[11px] font-medium text-slate-500 tabular-nums">
          <span>
            {activeIdx >= 0
              ? `Section ${activeIdx + 1} of ${sections.length}`
              : `${sections.length} section(s)`}
          </span>
          <span>
            {formatClock(currentTime)} / {formatClock(duration)} · {overallProgressPct}%
          </span>
        </div>
      </div>

      {/* Large Accessible Playback Controls */}
      <div className="flex flex-wrap items-center gap-2.5 pb-4 border-b border-slate-200/80">
        {status === "idle" || status === "error" ? (
          <button
            type="button"
            onClick={() => playSection(0)}
            disabled={!ttsSupported}
            className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-bold text-white hover:bg-navy-800 disabled:opacity-40 shadow-sm transition-colors"
          >
            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            Play All
          </button>
        ) : status === "loading" ? (
          <button
            type="button"
            disabled
            className="inline-flex items-center gap-2 rounded-xl bg-navy-900/80 px-5 py-2.5 text-sm font-bold text-white"
          >
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Generating...
          </button>
        ) : (
          <button
            type="button"
            onClick={handlePauseResume}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-700 shadow-sm transition-colors"
          >
            {status === "playing" ? (
              <Pause className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
            )}
            {status === "playing" ? "Pause" : "Resume"}
          </button>
        )}

        <button
          type="button"
          onClick={stopAll}
          disabled={status === "idle" && activeIdx === -1}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Square className="h-4 w-4" aria-hidden="true" />
          Stop
        </button>

        {activeIdx >= 0 && activeIdx < sections.length - 1 && (
          <button
            type="button"
            onClick={() => playSection(activeIdx + 1)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
            Next
          </button>
        )}

        <div className="flex items-center gap-2 ml-auto">
          <label
            htmlFor="voice-speed-select"
            className="text-xs font-semibold text-slate-600 tabular-nums"
          >
            Speed: {speed.toFixed(1)}×
          </label>
          <input
            id="voice-speed-select"
            type="range"
            min="0.6"
            max="1.8"
            step="0.1"
            value={speed}
            onChange={(e) => handleSpeedChange(Number(e.target.value))}
            className="w-24 sm:w-28 accent-teal-600"
            aria-label="Speech speed"
          />
        </div>
      </div>

      {/* Clickable Section List with Highlighting & Individual Replay */}
      <div className="mt-4 space-y-2 max-h-96 overflow-y-auto pr-1" aria-label="Explanation sections">
        {sections.map((sec, idx) => {
          const isCurrent = activeIdx === idx;
          return (
            <div
              key={sec.section_id ?? idx}
              className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 transition-all ${
                isCurrent
                  ? "bg-teal-50 border-teal-400 shadow-sm"
                  : "bg-white border-slate-200/70 hover:border-teal-200"
              }`}
              aria-current={isCurrent ? "true" : undefined}
            >
              <div className="min-w-0 flex-1">
                <p
                  className={`text-xs font-bold uppercase tracking-wider mb-1 ${
                    isCurrent ? "text-teal-800" : "text-slate-500"
                  }`}
                >
                  {idx + 1}. {sec.title}
                </p>
                <p className="text-sm leading-relaxed text-slate-800">{sec.text}</p>
              </div>
              <button
                type="button"
                disabled={!ttsSupported}
                onClick={() => playSection(idx)}
                className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40 ${
                  isCurrent && status === "playing"
                    ? "bg-teal-600 text-white"
                    : "bg-slate-100 text-navy-900 hover:bg-teal-100 hover:text-teal-900"
                }`}
                aria-label={`Play section ${sec.title}`}
              >
                {isCurrent ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {isCurrent ? "Replay" : "Listen"}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
