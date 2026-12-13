import jsQR from 'jsqr';
import { useEffect, useRef, type RefObject } from 'react';

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

/**
 * Reads QR codes from a live <video>: the native BarcodeDetector where the browser has it, jsQR on
 * canvas frames everywhere else. Calls onCode once per new
 * value, about 6 times a second, while `active`.
 */
export function useQrDecoder(
  videoRef: RefObject<HTMLVideoElement | null>,
  active: boolean,
  onCode: (raw: string) => void,
) {
  const last = useRef<string | null>(null);
  const cb = useRef(onCode);
  useEffect(() => {
    cb.current = onCode;
  }, [onCode]);

  useEffect(() => {
    if (!active) return undefined;
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    const detector = Ctor ? new Ctor({ formats: ['qr_code'] }) : null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let stopped = false;

    const emit = (raw: string | undefined) => {
      if (!raw || raw === last.current) return;
      last.current = raw;
      cb.current(raw);
    };

    const tick = async () => {
      const video = videoRef.current;
      if (stopped) return;
      if (video && video.readyState >= 2 && video.videoWidth) {
        try {
          if (detector) {
            const found = await detector.detect(video);
            emit(found[0]?.rawValue);
          } else if (ctx) {
            const w = Math.min(640, video.videoWidth);
            const h = Math.round((video.videoHeight / video.videoWidth) * w);
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(video, 0, 0, w, h);
            const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
            emit(code?.data);
          }
        } catch {
          // A frame that can't be read is skipped.
        }
      }
      if (!stopped) timer = window.setTimeout(() => void tick(), 160);
    };
    let timer = window.setTimeout(() => void tick(), 160);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [active, videoRef]);

  return { reset: () => (last.current = null) };
}
