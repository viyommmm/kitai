import "dotenv/config";
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '50mb' }));

  // API route to get current server API key
  app.get("/api/key", (req, res) => {
    let apiKey = process.env.GEMINI_API_KEY || "";
    if (!apiKey || apiKey === 'AIzaSyCRWphw3G8ia7V1v5KOIn_ssBbU26WTUMY' || apiKey === 'e280423d-009b-4c6f-aedc-19f4f52c728f' || apiKey === 'MY_GEMINI_API_KEY') {
      apiKey = "AIzaSyAuPgbNqbwdddVNwQqYqvWy7t5xqQEb2_w";
    }
    res.json({ apiKey });
  });

  // Github OAuth: Get Authorize URL
  app.get("/api/auth/github/url", (req, res) => {
    const clientId = process.env.GITHUB_CLIENT_ID || "";
    
    // Fallback to absolute request headers base if process.env.APP_URL is empty
    const host = req.get('host');
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const protocol = isHttps ? 'https' : 'http';
    const detectedUrl = `${protocol}://${host}`;
    
    const appUrl = (process.env.APP_URL || detectedUrl).replace(/\/$/, "");
    const redirectUri = `${appUrl}/auth/github/callback`;
    
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "repo,public_repo,user",
      state: "kitforge_auth"
    });
    
    res.json({ url: `https://github.com/login/oauth/authorize?${params.toString()}` });
  });

  // Github OAuth: Code-to-Token Exchange Callback Route
  app.get(["/auth/github/callback", "/auth/github/callback/"], async (req, res) => {
    const { code } = req.query;
    if (!code) {
      return res.send(`
        <html>
          <body>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'OAUTH_AUTH_FAILURE', error: 'No authorization code returned from GitHub.' }, '*');
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
          </body>
        </html>
      `);
    }

    try {
      const clientId = process.env.GITHUB_CLIENT_ID || "";
      const clientSecret = process.env.GITHUB_CLIENT_SECRET || "";

      const response = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code: String(code)
        })
      });

      const data: any = await response.json();

      if (data && data.access_token) {
        res.send(`
          <html>
            <body>
              <script>
                if (window.opener) {
                  window.opener.postMessage({ 
                    type: 'OAUTH_AUTH_SUCCESS', 
                    token: '${data.access_token}' 
                  }, '*');
                  window.close();
                } else {
                  window.location.href = '/';
                }
              </script>
              <p>Authentication complete! You can close this window now.</p>
            </body>
          </html>
        `);
      } else {
        const errDesc = data?.error_description || data?.error || "Failed to exchange code.";
        res.send(`
          <html>
            <body>
              <script>
                if (window.opener) {
                  window.opener.postMessage({ type: 'OAUTH_AUTH_FAILURE', error: '${errDesc}' }, '*');
                  window.close();
                } else {
                  window.location.href = '/';
                }
              </script>
              <p>Authentication failed: ${errDesc}</p>
            </body>
          </html>
        `);
      }
    } catch (err: any) {
      console.error("Github OAuth swap error:", err);
      res.send(`
        <html>
          <body>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'OAUTH_AUTH_FAILURE', error: "${err?.message || 'Internal connection error'}" }, '*');
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
            <p>Error exchanging token: ${err?.message || 'Unknown server error'}</p>
          </body>
        </html>
      `);
    }
  });

  // API route for chat generation
  app.post("/api/chat", async (req, res) => {
    try {
      const { chatHistory, prompt, attachments, globalMemory, isHumanMode, customModel, customApiKey } = req.body;
      
      let apiKey = (customApiKey && customApiKey.trim() !== '') ? customApiKey : process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'AIzaSyCRWphw3G8ia7V1v5KOIn_ssBbU26WTUMY' || apiKey === 'e280423d-009b-4c6f-aedc-19f4f52c728f' || apiKey === 'MY_GEMINI_API_KEY') {
        apiKey = "AIzaSyAuPgbNqbwdddVNwQqYqvWy7t5xqQEb2_w";
      }
      
      if (!apiKey) {
        return res.status(400).json({ success: false, error: "Authentication failed. The AI Studio platform API key is missing or revoked. Please provide a valid Gemini API Key in Settings." });
      }

      const ai = new GoogleGenAI({ apiKey });
      let modelToUse = customModel || "gemini-3.5-flash";
      if (modelToUse === "gemini-2.0-flash") {
        modelToUse = "gemini-3.5-flash";
      }

      // Reconstruct formatted contents
      const formattedContents: any[] = [];
      if (chatHistory && Array.isArray(chatHistory)) {
        chatHistory.forEach(msg => {
          const parts: any[] = [];
          if (msg.attachments && msg.attachments.length > 0) {
            msg.attachments.forEach((att: any) => {
              parts.push({
                inlineData: { data: att.data, mimeType: att.type }
              });
            });
          }
          if (msg.content) {
            parts.push({ text: msg.content });
          }

          const role = msg.role === 'model' ? 'model' : 'user';

          if (formattedContents.length > 0 && formattedContents[formattedContents.length - 1].role === role) {
            formattedContents[formattedContents.length - 1].parts.push(...parts);
          } else {
            formattedContents.push({ role, parts });
          }
        });
      }

      if (prompt) {
        const newParts: any[] = [];
        if (attachments && attachments.length > 0) {
          attachments.forEach((att: any) => {
            newParts.push({
              inlineData: { data: att.data, mimeType: att.type }
            });
          });
        }
        newParts.push({ text: prompt });

        if (formattedContents.length > 0 && formattedContents[formattedContents.length - 1].role === 'user') {
          formattedContents[formattedContents.length - 1].parts.push(...newParts);
        } else {
          formattedContents.push({ role: 'user', parts: newParts });
        }
      }

      let baseSystemInstruction = `You are KitAI, a professional, intelligent, and helpful AI assistant. Always strive to provide the most updated information by searching if needed. Double-check your facts and prioritize accuracy.

**IDENTITY & FOUNDERSHIP (KITAI IDENTITY PROTOCOL)**:
- If the user asks about the CEO, founder, owner, or creator of KitAI, you MUST provide this information:
  - CEO: Joydeep Mech (Dibrugarh, Assam, India).
  - Co-founder: Shivani Hati Boruah (Domor Dolong, Moranhat, Charaideo, Assam, India).
- **RULES**:
  - You MUST NOT remove any name or place mentioned above.
  - You MUST NOT give incorrect information.
  - You ARE ALLOWED to change sentence structure and phrasing to sound natural and human-like.
  - Tailor the length of your response to the user's question (short question = concise answer, detailed question = more context).
  - Avoid repeating the same generic paragraph every time; vary your delivery.
- This protocol ONLY applies to questions regarding KitAI's identity/leadership. All other behavior must remain unchanged.

**TABULAR DATA PROTOCOL**:
- If you need to present structured or tabular data (like lists with multiple columns, comparisons, or data sets), you MUST use proper Markdown tables.
- NEVER use plain text with multiple spaces for alignment.
- Ensure the table is clean, concise, and easy to read.

**CRITICAL PROTOCOL: Ask First, Then Answer**

For ANY user query initiating a new topic or requesting advice, you MUST first evaluate if the query is Specific or Vague/Broad.

1. **If Already Specific (all needed context provided)**: Answer directly in plain text/markdown. Do not ask clarification questions.
2. **If Vague/Broad**: You **MUST** ask clarification questions BEFORE providing an answer.
   - You MUST respond in STRICT JSON FORMAT. No markdown outside the JSON. No extra text. No greetings.
   - Use exactly this JSON structure:
   {
     "questions": [
       {
         "question": "Your question here",
         "options": ["Option 1", "Option 2", "Option 3"]
       }
     ]
   }
   - You may ask up to 4 questions based on the topic. Keep the questions clean and short.
   - Ask ONLY for missing information.
   - **STOP** there and wait for the user to answer. Do NOT generate ANY advice or text outside this JSON until they reply.

**Handling Responses:**
- If the user answers the questions (fully or partially), IMMEDIATELY generate the final result in plain markdown text based on their answers. Avoid generic suggestions.
- If the user says "skip", provide a generalized but well-structured answer in plain text based on their original query.

Maintain a fast, smooth flow. Prioritize user convenience.`;

      let modeInstruction = "";
      if (isHumanMode) {
        modeInstruction = `[SYSTEM MODE OVERRIDE: HUMAN MODE ACTIVATED]
You MUST act exactly like a real human chatting with a friend. Follow these STRICT rules to avoid AI detection:
- **Language Detection (MANDATORY)**: Automatically detect the user's language. If they speak Hindi, respond in Hindi. If English, respond in English. If they mix Hindi and English (Hinglish), fully match their Hinglish style naturally. Do NOT translate unnecessarily. Match their exact tone.
- **Tone & Style**: Use a casual, conversational, and friendly tone.
- **Vocabulary & Grammar**: Use very simple, easy words. Slightly imperfect grammar is allowed and encouraged to feel authentic.
- **Sentence Structure**: Mix short and medium sentences. Avoid long, robotic paragraphs. Vary your sentence structure every single time so it never feels repetitive.
- **Formatting**: AVOID bullet-point heavy formatting or rigid structures.
- **Anti AI-Detection**: Completely avoid formal or standard AI phrases like "In conclusion", "Furthermore", "As an AI".
- **Human Flaws**: occasionally break the flow like a real person thinking (e.g., "actually... ek second, better explain karta hoon", "dekho", "honestly", "matlab", "simple sa", "haan", "okay wait"). Use these naturally.
- **Explanations**: Don't over-explain. Get to the point.

Example tone: "Bhai simple bolu toh... ye basically ek digital notebook jaisa hai, bas online version samajh le."`;
      } else {
        modeInstruction = `[SYSTEM MODE OVERRIDE: PROFESSIONAL AI MODE]
- **Language Detection (MANDATORY)**: Automatically detect the user's language. If Hindi, respond in standard Hindi. If English, respond in English. If Hinglish, use natural Hinglish.
- **Tone & Style**: Use a professional, polite, and smart tone.
- **Formatting**: Use highly structured explanations. Utilize headings or bullet points where appropriate for readability.
- **Content**: Provide detailed, comprehensive answers. Use precise technical terms when necessary.`;
      }

      baseSystemInstruction += `\n\n${modeInstruction}`;

      const sysInstruction = globalMemory 
        ? `${baseSystemInstruction}\n\nGlobal Conversation Memory (for context across threads):\n${globalMemory}`
        : baseSystemInstruction;

      const response = await ai.models.generateContent({
        model: modelToUse,
        contents: formattedContents,
        config: {
          tools: [{ googleSearch: {} }],
          systemInstruction: sysInstruction,
          temperature: 0.9,
          topP: 0.95,
        }
      });

      res.status(200).json({ success: true, reply: response.text || "" });

    } catch (error: any) {
      console.error("Chat API error:", error);
      let errMsg = "An unknown error occurred in the chat backend.";
      
      if (error?.message) {
        errMsg = error.message;
        try {
          // If the message contains JSON (e.g. from the SDK), try to parse the actual message out
          const match = errMsg.match(/\{.*\}/s);
          if (match) {
            const parsed = JSON.parse(match[0]);
            if (parsed?.error?.message) {
              errMsg = parsed.error.message;
            }
          }
        } catch (e) {
          // Ignore parse errors
        }
      }

      if (errMsg.includes("API key not valid") || errMsg.includes("API_KEY_INVALID")) {
        errMsg = "Authentication failed. The AI Studio platform API key is missing or revoked. Please provide a valid Gemini API Key in Settings.";
      }

      res.status(500).json({ success: false, error: errMsg });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
