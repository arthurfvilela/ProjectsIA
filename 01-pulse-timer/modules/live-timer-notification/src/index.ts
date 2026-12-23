import { requireOptionalNativeModule } from 'expo-modules-core';

interface LiveTimerNotificationNative {
  showCountdown(
    title: string,
    body: string,
    subText: string,
    endAtMs: number,
    colorHex: string
  ): Promise<boolean>;
  dismiss(): Promise<boolean>;
}

const nativeModule =
  requireOptionalNativeModule<LiveTimerNotificationNative>(
    'LiveTimerNotification'
  );

export function isNativeCountdownAvailable(): boolean {
  return nativeModule !== null;
}

export async function showNativeCountdownNotification(
  title: string,
  body: string,
  subText: string,
  endAtMs: number,
  colorHex: string
): Promise<boolean> {
  if (!nativeModule) return false;
  try {
    return await nativeModule.showCountdown(
      title,
      body,
      subText,
      endAtMs,
      colorHex
    );
  } catch {
    return false;
  }
}

export async function dismissNativeCountdownNotification(): Promise<void> {
  if (!nativeModule) return;
  try {
    await nativeModule.dismiss();
  } catch {
    // Ignora caso não haja notificação ativa.
  }
}
