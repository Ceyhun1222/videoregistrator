export function initTelegram() {
  const tg = window.Telegram?.WebApp;
  if (!tg) return null;
  try {
    tg.ready();
    tg.expand();
    if (tg.isVersionAtLeast?.('6.1')) {
      tg.setHeaderColor?.('#0b0f14');
      tg.setBackgroundColor?.('#0b0f14');
    }
    if (tg.isVersionAtLeast?.('7.7')) tg.disableVerticalSwipes?.();
    if (tg.isVersionAtLeast?.('6.2')) tg.enableClosingConfirmation?.();
  } catch (e) {
    console.warn('Telegram init', e);
  }
  return tg;
}
