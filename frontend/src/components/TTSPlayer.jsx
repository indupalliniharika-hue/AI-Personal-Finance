import React from "react";
import VoiceExplanationPlayer from "./VoiceExplanationPlayer";

/**
 * Wrapper that adapts /tts/prepare/{filename} document sections into the unified
 * real-audio VoiceExplanationPlayer (edge-tts neural MP3 / gTTS for Punjabi).
 * Never silently falls back to an English voice for non-English text.
 */
export default function TTSPlayer({ ttsData, title = "Audio Document Reader" }) {
  if (!ttsData) return null;

  const langCode = ttsData.language?.code || "en";
  const langName = ttsData.language?.name || "English";
  const serverSupported =
    ttsData.server_tts_supported !== undefined
      ? Boolean(ttsData.server_tts_supported)
      : ttsData.language?.tts_supported !== false;

  const adaptedSections = (ttsData.sections || []).flatMap((sec) =>
    (sec.segments || []).map((seg, idx) => ({
      section_id: seg.segment_id ?? `${sec.page}-${idx}`,
      title: sec.label || `Page ${sec.page}`,
      text: seg.text,
      spoken_text: seg.text,
    }))
  );

  return (
    <VoiceExplanationPlayer
      sections={adaptedSections}
      languageCode={langCode}
      languageName={langName}
      ttsSupported={serverSupported}
      ttsVoice={ttsData.server_tts_voice || ttsData.language?.tts_voice || ""}
      ttsEngine={ttsData.server_tts_engine || ttsData.language?.tts_engine || ""}
      title={title}
    />
  );
}
