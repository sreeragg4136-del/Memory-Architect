export type DevicePermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface PermissionRequestResult {
  state: DevicePermissionState;
  error?: string;
}

export interface StoragePermissionSnapshot {
  state: DevicePermissionState;
  localAvailable: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  error?: string;
}

function isMediaDevicesSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices !== 'undefined' &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

function mapMediaError(err: unknown, deviceLabel: 'camera' | 'microphone'): PermissionRequestResult {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    const isPolicyBlocked =
      /permissions policy|feature policy|disallowed/i.test(message);
    return {
      state: 'denied',
      error: isPolicyBlocked
        ? `${deviceLabel === 'camera' ? 'Camera' : 'Microphone'} is blocked by this embedded frame. Open the app in a standalone browser tab to grant access.`
        : `${deviceLabel === 'camera' ? 'Camera' : 'Microphone'} access was denied. Enable it in your browser site settings and retry.`,
    };
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      state: 'unsupported',
      error: `No ${deviceLabel} was detected on this device.`,
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      state: 'prompt',
      error: `Your ${deviceLabel} is currently in use by another app or tab.`,
    };
  }

  if (name === 'SecurityError') {
    return {
      state: 'unsupported',
      error: `${deviceLabel === 'camera' ? 'Camera' : 'Microphone'} access requires HTTPS or a secure context.`,
    };
  }

  return {
    state: 'prompt',
    error: `Could not access ${deviceLabel}. Check your browser permissions or open in a standalone tab.`,
  };
}

async function queryBrowserPermission(name: 'camera' | 'microphone'): Promise<DevicePermissionState> {
  if (!isMediaDevicesSupported()) {
    return 'unsupported';
  }
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'prompt';
  }
  try {
    const status = await navigator.permissions.query({
      name: name as PermissionName,
    });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
    return 'prompt';
  } catch {
    // Safari / Firefox may reject camera/microphone in navigator.permissions.query
    return 'prompt';
  }
}

export async function queryCameraPermission(): Promise<DevicePermissionState> {
  return queryBrowserPermission('camera');
}

export async function queryMicrophonePermission(): Promise<DevicePermissionState> {
  return queryBrowserPermission('microphone');
}

export async function requestCameraPermission(): Promise<PermissionRequestResult> {
  if (!isMediaDevicesSupported()) {
    return {
      state: 'unsupported',
      error:
        typeof window !== 'undefined' && !window.isSecureContext
          ? 'Camera requires HTTPS. Open the app over a secure connection.'
          : 'Live camera API is unavailable here. You can still pick a photo from your device.',
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    stream.getTracks().forEach((track) => track.stop());
    return { state: 'granted' };
  } catch (err) {
    // Retry with unconstrained video if facingMode constraint failed on desktop
    const name = err instanceof DOMException || err instanceof Error ? err.name : '';
    if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
      try {
        const fallbackStream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
        fallbackStream.getTracks().forEach((track) => track.stop());
        return { state: 'granted' };
      } catch (fallbackErr) {
        return mapMediaError(fallbackErr, 'camera');
      }
    }
    return mapMediaError(err, 'camera');
  }
}

export async function requestMicrophonePermission(): Promise<PermissionRequestResult> {
  if (!isMediaDevicesSupported()) {
    return {
      state: 'unsupported',
      error:
        typeof window !== 'undefined' && !window.isSecureContext
          ? 'Microphone requires HTTPS. Open the app over a secure connection.'
          : 'Microphone capture is unavailable in this browser context.',
    };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: false,
    });
    stream.getTracks().forEach((track) => track.stop());
    return { state: 'granted' };
  } catch (err) {
    return mapMediaError(err, 'microphone');
  }
}

function testLocalStorageAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const probeKey = '__rf_storage_probe__';
    window.localStorage.setItem(probeKey, '1');
    window.localStorage.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

export async function queryStoragePermission(): Promise<StoragePermissionSnapshot> {
  const localAvailable = testLocalStorageAvailable();
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const estimate = await navigator.storage.estimate();
      usageBytes = typeof estimate.usage === 'number' ? estimate.usage : null;
      quotaBytes = typeof estimate.quota === 'number' ? estimate.quota : null;
    } catch {
      // Ignore storage estimate failures
    }
  }

  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
    return {
      state: localAvailable ? 'granted' : 'unsupported',
      localAvailable,
      usageBytes,
      quotaBytes,
    };
  }

  try {
    const persisted = await navigator.storage.persisted();
    return {
      state: persisted ? 'granted' : 'prompt',
      localAvailable,
      usageBytes,
      quotaBytes,
    };
  } catch {
    return {
      state: localAvailable ? 'prompt' : 'unsupported',
      localAvailable,
      usageBytes,
      quotaBytes,
    };
  }
}

export async function requestStoragePermission(): Promise<StoragePermissionSnapshot> {
  const current = await queryStoragePermission();

  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return {
      ...current,
      state: current.localAvailable ? 'granted' : 'unsupported',
      error: current.localAvailable
        ? undefined
        : 'Browser storage is blocked. Allow cookies/site storage in your browser settings.',
    };
  }

  try {
    const granted = await navigator.storage.persist();
    const refreshed = await queryStoragePermission();
    if (granted) {
      return { ...refreshed, state: 'granted' };
    }
    return {
      ...refreshed,
      state: 'prompt',
      error:
        'Browser kept storage as best-effort. Install the app (PWA) or allow notifications to grant persistent storage.',
    };
  } catch {
    return {
      ...current,
      state: current.localAvailable ? 'prompt' : 'denied',
      error: 'Persistent storage request was declined by the browser.',
    };
  }
}

export function formatBytesCompact(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
