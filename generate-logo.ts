import { GoogleGenAI } from "@google/genai";
import * as fs from 'fs';
import * as path from 'path';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function run() {
  const prompt = `A unique and aesthetic logo design for a modern AI product named "KitAI". Text should look handwritten, soft, and slightly irregular (like casual marker or brush style), clean and readable. Black or dark text on light soft beige or off-white background. Include a minimal aesthetic symbol like an abstract AI brain, spark, dot, or wave next to the text. Warm brown or subtle gold tone accents. Mood is calm, smart, modern, real startup brand. Nothing too complex.`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash-image',
      contents: prompt
    });

    for (const part of response.candidates?.[0]?.content?.parts || []) {
      if (part.inlineData) {
        const base64EncodeString = part.inlineData.data;
        // save to public folder
        const publicDir = path.resolve('./public');
        if (!fs.existsSync(publicDir)) {
          fs.mkdirSync(publicDir);
        }
        fs.writeFileSync(path.join(publicDir, 'kitai-logo.jpg'), Buffer.from(base64EncodeString, 'base64'));
        console.log("Logo generated successfully!");
        return;
      }
    }
    console.log("No inline image data found.");
  } catch (err) {
    console.error("Error generating logo:", err);
  }
}

run();
