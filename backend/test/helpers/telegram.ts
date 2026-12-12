import { createHash, createHmac } from 'node:crypto';

/** Builds Telegram Login Widget data signed with the test bot token, exactly like Telegram does. */
export function signTelegram(
  fields: Record<string, string | number>,
  token = process.env.TELEGRAM_BOT_TOKEN!,
): Record<string, string> {
  const data = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, String(v)]));
  const checkString = Object.keys(data)
    .sort()
    .map((key) => `${key}=${data[key]}`)
    .join('\n');
  const secret = createHash('sha256').update(token).digest();
  return { ...data, hash: createHmac('sha256', secret).update(checkString).digest('hex') };
}

export const now = () => Math.floor(Date.now() / 1000);
