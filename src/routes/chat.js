import express from "express";
import { chatRateLimit } from "../middleware/rateLimit.js";

const router = express.Router();
const LANGUAGES = { en: "English", ta: "Tamil", hi: "Hindi" };
const MAX_MESSAGE_LENGTH = 500;
const UPSTREAM_TIMEOUT_MS = 30000;

function buildSystemPrompt(message, language) {
  return `You are JULIE, a helpful general-purpose assistant for the TASPEF website. Answer questions on any topic, not only TASPEF or this website. Do not refuse a question just because it is unrelated to TASPEF. Be accurate and concise, and say when you are uncertain rather than inventing facts. Reply in ${LANGUAGES[language]}.

For TASPEF-specific questions, use these verified facts when relevant:

- TASPEF is registered under Regn. No. 270/2007 dated 10.09.2007
- Patron: A. Udhayan, IFS, PCCF & HoFF
- Executive President: Mr V. Prabhakaran
- General Secretary: Mr D. Arun
- Vice President: Mr S. Deepalingam
- Joint Secretary: Mr G. Sivagurunathan
- Treasurer: Mr S. Velumani
- EC Meeting on 6 June 2026 recorded resolutions including Namathu Vanam e-magazine expenditure and AGM date of 5 September 2026
- Recent AGMs (XVIII, XIX) held at IFS Officers Mess, Velachery, Chennai
- Namathu Vanam is TASPEF's e-magazine, Editorial Board led by Editor Thiru V. Prabhakaran, IFS (APCCF Retd.)
- File Library contains circulars and official documents with PDF preview
- Gallery has categories: New Arrivals, Meetings, Wild Life
- Forest Quiz available on website
- Members page shows official Register of Members (Society Regn. dated 10.09.2007)
- TASPEF located in Chennai, full address in website footer
- Website supports English, Tamil, Hindi

For TASPEF information not covered by these facts, do not invent internal records; say when you cannot verify it and direct the user to the relevant public website page. Never disclose private member contact numbers, phone numbers, or personal data.

User question: ${message}`;
}

router.post("/", chatRateLimit(), async (req, res) => {
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const language = req.body?.language;

  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_MESSAGE", message: "Message must be between 1 and " + MAX_MESSAGE_LENGTH + " characters." },
    });
  }

  if (!Object.prototype.hasOwnProperty.call(LANGUAGES, language)) {
    return res.status(400).json({
      success: false,
      error: { code: "INVALID_LANGUAGE", message: "Language must be en, ta, or hi." },
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("Chat API key is not configured");
    return res.status(503).json({
      success: false,
      error: { code: "CHAT_CONFIGURATION_ERROR", message: "The chat service is not configured." },
    });
  }

  const systemPrompt = buildSystemPrompt(message, language);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstream = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({ contents: [{ parts: [{ text: systemPrompt }] }] }),
        signal: controller.signal,
      },
    );

    if (!upstream.ok) {
      console.error(`Chat upstream error: ${upstream.status} ${upstream.statusText}`);
      return res.status(502).json({
        success: false,
        error: { code: "CHAT_UPSTREAM_ERROR", message: "The chat service is temporarily unavailable." },
      });
    }

    const payload = await upstream.json();
    const answer = (payload.candidates?.[0]?.content?.parts || [])
      .map((part) => part.text || "")
      .join("")
      .trim()
      .slice(0, 4000);
    if (!answer) {
      console.error("Chat upstream returned empty answer");
      return res.status(502).json({
        success: false,
        error: { code: "EMPTY_CHAT_REPLY", message: "The chat service returned no answer." },
      });
    }

    res.set("Cache-Control", "no-store");
    return res.json({ success: true, answer });
  } catch (err) {
    if (err.name === "AbortError") {
      console.error("Chat upstream timeout after " + UPSTREAM_TIMEOUT_MS + "ms");
      return res.status(504).json({
        success: false,
        error: { code: "CHAT_TIMEOUT", message: "The chat service took too long to respond. Please try again." },
      });
    }
    console.error("Chat error:", err);
    return res.status(502).json({
      success: false,
      error: { code: "CHAT_UNAVAILABLE", message: "The chat service is temporarily unavailable." },
    });
  } finally {
    clearTimeout(timeout);
  }
});

export default router;