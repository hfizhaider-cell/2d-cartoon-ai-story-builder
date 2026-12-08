const MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function POST(request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return json({ error: "Vercel environment variable GEMINI_API_KEY set nahi hai." }, 503);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }

  const action = body.action === "script" ? "script" : body.action === "ideas" ? "ideas" : null;
  if (!action) return json({ error: "Unknown action." }, 400);

  const allowedCategories = ["Funny", "Sad", "Love", "Moral", "Islamic", "Horror", "Adventure", "Historical", "Romantic"];
  const category = allowedCategories.includes(body.category) ? body.category : "Funny";
  const allowedLanguages = ["Hindi", "Urdu", "English", "Hinglish"];
  const language = allowedLanguages.includes(body.language) ? body.language : "Hindi";
  const audience = String(body.audience || "Family-friendly, all ages").slice(0, 80);
  const theme = String(body.theme || "").slice(0, 500);
  const title = String(body.ideaTitle || "").slice(0, 180);
  const summary = String(body.ideaSummary || "").slice(0, 500);
  const totalSeconds = Math.min(600, Math.max(5, Number(body.totalSeconds) || 60));
  const clipSeconds = Math.min(30, Math.max(3, Number(body.clipSeconds) || 8));
  const videoTool = String(body.videoTool || "AI video tool").slice(0, 80);

  const common = `You are an expert 2D cartoon storyteller. Create original, coherent, easy-to-understand stories for animated videos. Category: ${category}. Language: ${language}. Audience: ${audience}. Target total video duration: ${totalSeconds} seconds. The user's AI video tool is ${videoTool}; each clip can be at most ${clipSeconds} seconds. Theme or user hint: ${theme || "None"}.

Rules: family-friendly, clear cause-and-effect, strong beginning, engaging middle, satisfying ending, natural dialogue with speaker names (Name: dialogue), no confusing metaphors, no unnecessary characters. Fit the story to the target duration; keep dialogue speakable at a natural pace and leave about one second of silence per clip for visual setup/reaction. Do not write video prompts yet. Do not claim invented historical events are factual; for historical category, clearly make it a fictional story inspired by a period unless the user supplied verified facts. Islamic category must be respectful and avoid inventing Quran or Hadith quotations. Horror must be playful spooky, not graphic. Romance must involve young-adult characters only; children may have friendship, never romance. Avoid gore, injury, weapons, hate, sexual content, and real-person likenesses.`;

  const prompt = action === "ideas"
    ? `${common}\n\nGenerate exactly 12 distinct, catchy story ideas. Each idea must be one-line title plus a short 1-2 sentence summary. Avoid repeating common generic plots. Return ONLY valid JSON in this exact shape: {"ideas":[{"title":"...","summary":"..."}]}.`
    : `${common}\n\nWrite the complete short script for this selected idea. Idea title: ${title}. Idea summary: ${summary}. The script must fit approximately ${totalSeconds} seconds. Use a few characters, clear speaker labels, simple natural dialogue in ${language}, and a satisfying ending. Return ONLY valid JSON in this exact shape: {"script":"Narrator: ...\\nCharacter: ..."}.`;

  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.9, maxOutputTokens: action === "ideas" ? 1800 : 2400 },
      }),
    });
    const result = await response.json();
    if (!response.ok) {
      const message = result?.error?.message || "Gemini API request failed.";
      return json({ error: message }, response.status === 429 ? 429 : 502);
    }
    const raw = result?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch {
      const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      try { parsed = JSON.parse(cleaned); } catch { return json({ error: "AI ka response samajh nahi aaya. Dobara generate karein." }, 502); }
    }
    if (action === "ideas") {
      const ideas = Array.isArray(parsed.ideas) ? parsed.ideas.slice(0, 12).map(x => ({ title: String(x.title || "Story idea").slice(0, 180), summary: String(x.summary || "").slice(0, 500) })) : [];
      if (!ideas.length) return json({ error: "AI ne ideas nahi diye. Dobara try karein." }, 502);
      return json({ ideas });
    }
    const script = String(parsed.script || "").trim();
    if (!script) return json({ error: "AI ne script nahi di. Dobara try karein." }, 502);
    return json({ script });
  } catch (error) {
    return json({ error: "AI service se connection nahi ho saka. Internet ya API settings check karein." }, 502);
  }
}
