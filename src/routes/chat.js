import express from "express";
import { chatRateLimit } from "../middleware/rateLimit.js";

const router = express.Router();
const LANGUAGES = { en: "English", ta: "Tamil", hi: "Hindi" };
const MAX_MESSAGE_LENGTH = 500;

// Public, stateless chat proxy. It intentionally has no auth or database imports.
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

  const systemPrompt = "You are JULIE, a helpful website assistant. Reply clearly and concisely in " + LANGUAGES[language] + ". You may answer general questions, but you do not have access to private TASPEF member records. Never invent TASPEF internal records, and never disclose private member contact numbers or personal data. If asked for a TASPEF record you cannot verify, say so and direct the user to the relevant public website page. User question: " + message;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const upstream = await fetch(
      "https://text.pollinations.ai/" + encodeURIComponent(systemPrompt),
      { headers: { Accept: "text/plain" }, signal: controller.signal },
    );

    if (!upstream.ok) {
      return res.status(502).json({
        success: false,
        error: { code: "CHAT_UPSTREAM_ERROR", message: "The chat service is temporarily unavailable." },
      });
    }

    const answer = (await upstream.text()).trim().slice(0, 4000);
    if (!answer) {
      return res.status(502).json({
        success: false,
        error: { code: "EMPTY_CHAT_REPLY", message: "The chat service returned no answer." },
      });
    }

    res.set("Cache-Control", "no-store");
    return res.json({ success: true, answer });
  } catch {
    return res.status(502).json({
      success: false,
      error: { code: "CHAT_UNAVAILABLE", message: "The chat service is temporarily unavailable." },
    });
  } finally {
    clearTimeout(timeout);
  }
});

export default router;