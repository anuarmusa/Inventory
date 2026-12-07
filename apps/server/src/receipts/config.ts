import { openAiReader } from './openai-reader.ts';
import type { ReceiptReader } from './reader.ts';

/**
 * Reading Receipts is on only when both OPENAI_API_KEY and OPENAI_MODEL are set (spec §14). There is
 * no built-in model: the household picks one that reads images and supports structured outputs.
 */
export function readerFromEnv(env: Record<string, string | undefined>): { reader?: ReceiptReader; message: string } {
  const apiKey = env.OPENAI_API_KEY?.trim();
  const model = env.OPENAI_MODEL?.trim();
  const reasoningEffort = env.OPENAI_REASONING_EFFORT?.trim() || undefined;
  if (apiKey && model) {
    return {
      reader: openAiReader({ apiKey, model, reasoningEffort }),
      message: `Reading receipts with OpenAI model ${model}${reasoningEffort ? ` (reasoning effort ${reasoningEffort})` : ''}.`,
    };
  }
  const missing = [!apiKey && 'OPENAI_API_KEY', !model && 'OPENAI_MODEL'].filter(Boolean).join(' and ');
  return { message: `Reading receipts is off: set ${missing} in .env to turn it on.` };
}
