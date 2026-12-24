"""Multilingual neural Text-to-Speech synthesis service using edge-tts and gTTS.

- Uses verified Microsoft Edge Neural voices via `edge-tts` (free, no API key required)
  for English, Telugu, Hindi, Tamil, Kannada, Malayalam, Bengali, Marathi, Gujarati,
  Urdu, Spanish, French, German, Portuguese, Arabic, Chinese, Japanese, Korean, and Russian.
- Uses `gTTS` for Punjabi (`pa`), where `edge-tts` does not provide a voice, and as a
  same-language fallback if `edge-tts` fails transiently.
- Honestly marks Odia (`or`) as unsupported because neither engine provides an Odia voice.
- NEVER silently substitutes an English voice for non-English text.
"""

import asyncio
import io
import re
from typing import Any

import edge_tts
from gtts import gTTS

# Verified via live edge_tts.list_voices() and gtts.lang.tts_langs()
TTS_VOICE_MAP: dict[str, dict[str, Any]] = {
    "en": {"supported": True, "engine": "edge-tts", "voice": "en-IN-NeerjaNeural", "alt_voice": "en-IN-PrabhatNeural", "gtts_code": "en"},
    "te": {"supported": True, "engine": "edge-tts", "voice": "te-IN-ShrutiNeural", "alt_voice": "te-IN-MohanNeural", "gtts_code": "te"},
    "hi": {"supported": True, "engine": "edge-tts", "voice": "hi-IN-SwaraNeural", "alt_voice": "hi-IN-MadhurNeural", "gtts_code": "hi"},
    "ta": {"supported": True, "engine": "edge-tts", "voice": "ta-IN-PallaviNeural", "alt_voice": "ta-IN-ValluvarNeural", "gtts_code": "ta"},
    "kn": {"supported": True, "engine": "edge-tts", "voice": "kn-IN-SapnaNeural", "alt_voice": "kn-IN-GaganNeural", "gtts_code": "kn"},
    "ml": {"supported": True, "engine": "edge-tts", "voice": "ml-IN-SobhanaNeural", "alt_voice": "ml-IN-MidhunNeural", "gtts_code": "ml"},
    "bn": {"supported": True, "engine": "edge-tts", "voice": "bn-IN-TanishaaNeural", "alt_voice": "bn-IN-BashkarNeural", "gtts_code": "bn"},
    "mr": {"supported": True, "engine": "edge-tts", "voice": "mr-IN-AarohiNeural", "alt_voice": "mr-IN-ManoharNeural", "gtts_code": "mr"},
    "gu": {"supported": True, "engine": "edge-tts", "voice": "gu-IN-DhwaniNeural", "alt_voice": "gu-IN-NiranjanNeural", "gtts_code": "gu"},
    "pa": {"supported": True, "engine": "gtts", "voice": "gtts-pa", "alt_voice": None, "gtts_code": "pa"},
    "or": {"supported": False, "engine": None, "voice": None, "alt_voice": None, "gtts_code": None},
    "ur": {"supported": True, "engine": "edge-tts", "voice": "ur-IN-GulNeural", "alt_voice": "ur-PK-UzmaNeural", "gtts_code": "ur"},
    "es": {"supported": True, "engine": "edge-tts", "voice": "es-ES-ElviraNeural", "alt_voice": "es-ES-AlvaroNeural", "gtts_code": "es"},
    "fr": {"supported": True, "engine": "edge-tts", "voice": "fr-FR-YvetteNeural", "alt_voice": "fr-FR-YvesNeural", "gtts_code": "fr"},
    "de": {"supported": True, "engine": "edge-tts", "voice": "de-DE-TanjaNeural", "alt_voice": "de-DE-ChristophNeural", "gtts_code": "de"},
    "pt": {"supported": True, "engine": "edge-tts", "voice": "pt-BR-FranciscaNeural", "alt_voice": "pt-BR-AntonioNeural", "gtts_code": "pt"},
    "ar": {"supported": True, "engine": "edge-tts", "voice": "ar-SA-ZariyahNeural", "alt_voice": "ar-SA-HamedNeural", "gtts_code": "ar"},
    "zh": {"supported": True, "engine": "edge-tts", "voice": "zh-CN-XiaoxiaoNeural", "alt_voice": "zh-CN-YunxiNeural", "gtts_code": "zh-CN"},
    "ja": {"supported": True, "engine": "edge-tts", "voice": "ja-JP-NanamiNeural", "alt_voice": "ja-JP-KeitaNeural", "gtts_code": "ja"},
    "ko": {"supported": True, "engine": "edge-tts", "voice": "ko-KR-SunHiNeural", "alt_voice": "ko-KR-InJoonNeural", "gtts_code": "ko"},
    "ru": {"supported": True, "engine": "edge-tts", "voice": "ru-RU-SvetlanaNeural", "alt_voice": "ru-RU-DmitryNeural", "gtts_code": "ru"},
}

LOCALIZED_SECTION_LABELS: dict[str, dict[str, str]] = {
    "en": {
        "simple_summary": "Summary",
        "amounts": "Important Amounts",
        "interest_rates": "Interest Rates",
        "emi": "Monthly EMI",
        "fees": "Fees and Charges",
        "penalties": "Penalties and Late Fees",
        "payment_dates": "Payment Deadlines",
        "financial_terms": "Simple Term Explanations",
        "missing_information": "Information Not Found",
    },
    "te": {
        "simple_summary": "సులభమైన వివరణ",
        "amounts": "ముఖ్యమైన మొత్తాలు",
        "interest_rates": "వడ్డీ రేట్లు",
        "emi": "నెలవారీ EMI",
        "fees": "ఫీజులు మరియు ఛార్జీలు",
        "penalties": "జరిమానాలు",
        "payment_dates": "చెల్లింపు చివరి తేదీలు",
        "financial_terms": "పదాల సులభ అర్థాలు",
        "missing_information": "పత్రంలో లేని వివరాలు",
    },
    "hi": {
        "simple_summary": "आसान सारांश",
        "amounts": "मुख्य राशियाँ",
        "interest_rates": "ब्याज दर",
        "emi": "मासिक ईएमआई",
        "fees": "शुल्क और चार्ज",
        "penalties": "जुर्माना और देर से भुगतान शुल्क",
        "payment_dates": "भुगतान की अंतिम तिथियाँ",
        "financial_terms": "शब्दों का आसान अर्थ",
        "missing_information": "दस्तावेज़ में नहीं मिली जानकारी",
    },
    "ta": {
        "simple_summary": "எளிய விளக்கம்",
        "amounts": "முக்கிய தொகைகள்",
        "interest_rates": "வட்டி விகிதம்",
        "emi": "மாதாந்திர தவணை (EMI)",
        "fees": "கட்டணங்கள்",
        "penalties": "அபராதங்கள்",
        "payment_dates": "செலுத்த வேண்டிய தேதிகள்",
        "financial_terms": "சொற்களின் எளிய பொருள்",
        "missing_information": "ஆவணத்தில் இல்லாத தகவல்கள்",
    },
    "kn": {
        "simple_summary": "ಸರಳ ವಿವರಣೆ",
        "amounts": "ಮುಖ್ಯ ಮೊತ್ತಗಳು",
        "interest_rates": "ಬಡ್ಡಿ ದರ",
        "emi": "ಮಾಸಿಕ ಕಂತು (EMI)",
        "fees": "ಶುಲ್ಕಗಳು",
        "penalties": "ದಂಡಗಳು",
        "payment_dates": "ಪಾವತಿ ದಿನಾಂಕಗಳು",
        "financial_terms": "ಪದಗಳ ಸರಳ ಅರ್ಥ",
        "missing_information": "ದಾಖಲೆಯಲ್ಲಿ ಸಿಗದ ಮಾಹಿತಿ",
    },
    "ml": {
        "simple_summary": "ലളിതമായ വിശദീകരണം",
        "amounts": "പ്രധാന തുകകൾ",
        "interest_rates": "പലിശ നിരക്ക്",
        "emi": "മാസതവണ (EMI)",
        "fees": "ഫീസുകൾ",
        "penalties": "പിഴകൾ",
        "payment_dates": "അടയ്ക്കേണ്ട തീയതികൾ",
        "financial_terms": "പദങ്ങളുടെ ലളിതമായ അർത്ഥം",
        "missing_information": "രേഖയിൽ ഇല്ലാത്ത വിവരങ്ങൾ",
    },
}

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?।॥\n])\s+")
_MAX_TTS_CHUNK_CHARS = 1800


class TTSUnsupportedLanguageError(Exception):
    """Raised when no real TTS voice exists for the requested language."""


class TTSSynthesisError(Exception):
    """Raised when speech synthesis fails across available engines."""


def get_tts_voice_config(language_code: str) -> dict[str, Any] | None:
    """Return verified TTS capability config for a language code."""
    return TTS_VOICE_MAP.get((language_code or "").strip().lower())


def list_tts_capabilities() -> dict[str, dict[str, Any]]:
    """Return verified voice capability map for all supported languages."""
    return dict(TTS_VOICE_MAP)


def _format_edge_rate(speed: float) -> str:
    """Convert numeric playback speed (0.6 - 1.8) to edge-tts rate string."""
    clamped = max(0.5, min(2.0, float(speed)))
    pct = int(round((clamped - 1.0) * 100))
    return f"+{pct}%" if pct >= 0 else f"{pct}%"


def _clean_text_for_speech(text: str) -> str:
    """Clean markdown symbols and normalize whitespace for natural speech output."""
    cleaned = str(text or "")
    cleaned = re.sub(r"[*_`#]+", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned.strip()


def split_text_for_speech(text: str, max_chars: int = _MAX_TTS_CHUNK_CHARS) -> list[str]:
    """Split long text cleanly into manageable speech chunks without cutting words."""
    cleaned = _clean_text_for_speech(text)
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(cleaned) if s.strip()]
    chunks: list[str] = []
    current = ""

    for sentence in sentences:
        if len(sentence) > max_chars:
            if current:
                chunks.append(current)
                current = ""
            start = 0
            while start < len(sentence):
                end = min(start + max_chars, len(sentence))
                if end < len(sentence):
                    space = sentence.rfind(" ", start + max_chars // 2, end)
                    if space != -1:
                        end = space
                piece = sentence[start:end].strip()
                if piece:
                    chunks.append(piece)
                start = end
            continue

        candidate = f"{current} {sentence}".strip() if current else sentence
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                chunks.append(current)
            current = sentence

    if current:
        chunks.append(current)
    return chunks


async def _synthesize_with_edge_tts(text: str, voice: str, speed: float) -> bytes:
    """Synthesize text into MP3 bytes using Microsoft Neural voices via edge-tts."""
    rate_str = _format_edge_rate(speed)
    chunks = split_text_for_speech(text, max_chars=_MAX_TTS_CHUNK_CHARS)
    audio_buffer = bytearray()

    for chunk in chunks:
        communicate = edge_tts.Communicate(chunk, voice=voice, rate=rate_str)
        async for message in communicate.stream():
            if message.get("type") == "audio" and message.get("data"):
                audio_buffer.extend(message["data"])

    return bytes(audio_buffer)


def _synthesize_with_gtts(text: str, gtts_code: str, slow: bool = False) -> bytes:
    """Synthesize text into MP3 bytes using gTTS (same-language fallback / Punjabi)."""
    chunks = split_text_for_speech(text, max_chars=900)
    audio_buffer = io.BytesIO()
    for chunk in chunks:
        tts = gTTS(text=chunk, lang=gtts_code, slow=slow)
        tts.write_to_fp(audio_buffer)
    return audio_buffer.getvalue()


async def synthesize_speech_bytes(
    text: str,
    language_code: str,
    *,
    speed: float = 1.0,
    voice_override: str | None = None,
) -> tuple[bytes, str, str]:
    """Synthesize speech in the requested language and return (mp3_bytes, engine, voice_used).

    Raises:
        TTSUnsupportedLanguageError: If no real voice exists for the language.
        TTSSynthesisError: If text is empty or synthesis fails on all same-language engines.
    """
    code = (language_code or "").strip().lower()
    cfg = get_tts_voice_config(code)
    if cfg is None:
        raise TTSUnsupportedLanguageError(f"Unsupported language code '{language_code}'.")
    if not cfg.get("supported"):
        raise TTSUnsupportedLanguageError(
            f"Voice output is currently unavailable for language '{code}'. "
            "Translation and text reading are still available."
        )

    cleaned = _clean_text_for_speech(text)
    if not cleaned:
        raise TTSSynthesisError("No readable text provided for speech synthesis.")

    errors: list[str] = []

    # 1. Preferred engine: edge-tts neural voice
    if cfg["engine"] == "edge-tts" and cfg["voice"]:
        chosen_voice = cfg["voice"]
        if voice_override and voice_override in {cfg["voice"], cfg.get("alt_voice")}:
            chosen_voice = voice_override
        try:
            audio = await _synthesize_with_edge_tts(cleaned, chosen_voice, speed)
            if audio:
                return audio, "edge-tts", chosen_voice
            errors.append("edge-tts returned empty audio.")
        except Exception as exc:
            errors.append(f"edge-tts failed: {type(exc).__name__}")

    # 2. Same-language engine or fallback: gTTS (never substitutes English for non-English!)
    gtts_code = cfg.get("gtts_code")
    if gtts_code:
        try:
            slow = float(speed) < 0.85
            audio = await asyncio.to_thread(_synthesize_with_gtts, cleaned, gtts_code, slow)
            if audio:
                return audio, "gtts", f"gtts-{gtts_code}"
            errors.append("gTTS returned empty audio.")
        except Exception as exc:
            errors.append(f"gTTS failed: {type(exc).__name__}")

    raise TTSSynthesisError(
        f"Could not generate audio for language '{code}'. "
        f"Details: {'; '.join(errors) or 'No voice engine succeeded.'}"
    )


def build_explanation_speech_sections(
    summary: dict[str, Any],
    language_code: str = "en",
) -> list[dict[str, Any]]:
    """Convert a structured AI summary object into ordered spoken sections."""
    code = (language_code or "en").strip().lower()
    labels = LOCALIZED_SECTION_LABELS.get(code, LOCALIZED_SECTION_LABELS["en"])
    sections: list[dict[str, Any]] = []
    sec_id = 0

    def add_section(key: str, text_value: str) -> None:
        nonlocal sec_id
        cleaned = _clean_text_for_speech(text_value)
        if not cleaned:
            return
        title = labels.get(key, key.replace("_", " ").title())
        sections.append(
            {
                "section_id": sec_id,
                "key": key,
                "title": title,
                "text": cleaned,
                "spoken_text": f"{title}. {cleaned}",
                "estimated_duration_seconds": round(max(1.5, len(cleaned.split()) / 2.3), 1),
            }
        )
        sec_id += 1

    if summary.get("simple_summary"):
        add_section("simple_summary", str(summary["simple_summary"]))

    for list_key in ("amounts", "interest_rates", "emi", "fees", "penalties", "payment_dates"):
        items = summary.get(list_key)
        if isinstance(items, list) and items:
            joined = ". ".join(str(x).strip() for x in items if str(x).strip())
            add_section(list_key, joined)

    terms = summary.get("financial_terms")
    if isinstance(terms, list) and terms:
        term_lines = [
            f"{str(t.get('term', '')).strip()}: {str(t.get('explanation', '')).strip()}"
            for t in terms
            if isinstance(t, dict) and t.get("term") and t.get("explanation")
        ]
        if term_lines:
            add_section("financial_terms", ". ".join(term_lines))

    missing = summary.get("missing_information")
    if isinstance(missing, list) and missing:
        joined = ". ".join(str(x).strip() for x in missing if str(x).strip())
        add_section("missing_information", joined)

    return sections
