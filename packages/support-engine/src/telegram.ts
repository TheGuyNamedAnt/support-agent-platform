import TelegramBot from 'node-telegram-bot-api';

let telegramBot: TelegramBot | null = null;

/**
 * Get the shared TelegramBot singleton.
 * Returns null if TELEGRAM_BOT_TOKEN is not configured.
 */
export function getTelegramBot(): TelegramBot | null {
  if (telegramBot) return telegramBot;

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return null;

  telegramBot = new TelegramBot(token);
  return telegramBot;
}

/**
 * Get the admin chat ID for sending notifications.
 */
export function getAdminChatId(): string | undefined {
  return process.env.TELEGRAM_ADMIN_CHAT_ID;
}

/**
 * Send a Telegram message to the admin. Returns true on success.
 */
export async function sendTelegramMessage(text: string): Promise<boolean> {
  const bot = getTelegramBot();
  const chatId = getAdminChatId();

  if (!bot || !chatId) return false;

  try {
    await bot.sendMessage(chatId, text);
    return true;
  } catch (err) {
    console.error('[telegram] Failed to send message:', err);
    return false;
  }
}
