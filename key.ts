import "dotenv/config";
import type { VercelRequest, VercelResponse } from "@vercel/node";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  let apiKey = process.env.GEMINI_API_KEY || "";
  if (!apiKey || apiKey === 'AIzaSyCRWphw3G8ia7V1v5KOIn_ssBbU26WTUMY' || apiKey === 'e280423d-009b-4c6f-aedc-19f4f52c728f' || apiKey === 'MY_GEMINI_API_KEY') {
    apiKey = "AIzaSyAuPgbNqbwdddVNwQqYqvWy7t5xqQEb2_w";
  }

  return res.status(200).json({ apiKey });
}
