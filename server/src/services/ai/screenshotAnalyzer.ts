import OpenAI from 'openai';
import dotenv from 'dotenv';
dotenv.config();

export interface ScreenshotAnalysis {
  issues: ScreenshotIssue[];
  suggestions: string[];
  layoutDescription: string;
  fixPriority: 'high' | 'medium' | 'low';
}

export interface ScreenshotIssue {
  type: 'layout' | 'style' | 'functionality' | 'responsiveness' | 'accessibility';
  description: string;
  component?: string;
  suggestedFix?: string;
}

export class ScreenshotAnalyzer {
  private client: OpenAI;

  constructor() {
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) throw new Error('DEEPSEEK_API_KEY missing in .env');
    this.client = new OpenAI({
      apiKey,
      baseURL: 'https://api.deepseek.com',
    });
  }

  async analyze(imageBase64: string, context?: string, files?: Record<string, string>): Promise<ScreenshotAnalysis> {
    const filesInfo = files
      ? `\nProject files available:\n${Object.keys(files).join('\n')}`
      : '';

    const response = await this.client.chat.completions.create({
      model: 'deepseek-chat',
      max_tokens: 4000,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${imageBase64}` },
            },
            {
              type: 'text',
              text: `Analyze this screenshot of a web application. ${context || ''}${filesInfo}

Respond with a JSON object:
{
  "issues": [
    {
      "type": "layout|style|functionality|responsiveness|accessibility",
      "description": "description of the issue",
      "component": "optional: which component",
      "suggestedFix": "optional: how to fix"
    }
  ],
  "suggestions": ["suggestion 1", "suggestion 2"],
  "layoutDescription": "brief description of what you see",
  "fixPriority": "high|medium|low"
}

Return ONLY the JSON, no other text.`,
            },
          ],
        },
      ],
    });

    const text = response.choices[0]?.message?.content || '';

    try {
      const clean = text.replace(/```json|```/g, '').trim();
      return JSON.parse(clean) as ScreenshotAnalysis;
    } catch {
      return {
        issues: [],
        suggestions: [text],
        layoutDescription: 'Unable to parse structured analysis',
        fixPriority: 'medium',
      };
    }
  }

  async compareScreenshots(
    beforeBase64: string,
    afterBase64: string,
    expectedChange?: string
  ): Promise<{ success: boolean; description: string; remainingIssues: string[] }> {
    const response = await this.client.chat.completions.create({
      model: 'deepseek-chat',
      max_tokens: 2000,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:image/png;base64,${beforeBase64}` } },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${afterBase64}` } },
            {
              type: 'text',
              text: `Compare these two screenshots (before and after a code change).
Expected change: ${expectedChange || 'general improvement'}

Respond with JSON:
{
  "success": true/false,
  "description": "what changed",
  "remainingIssues": ["issue 1", "issue 2"]
}`,
            },
          ],
        },
      ],
    });

    const text = response.choices[0]?.message?.content || '';
    try {
      return JSON.parse(text.replace(/```json|```/g, '').trim());
    } catch {
      return { success: false, description: text, remainingIssues: [] };
    }
  }
}
