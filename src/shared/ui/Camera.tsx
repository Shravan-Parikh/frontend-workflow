import { Camera as CameraIcon, CameraOff, ImageUp, RotateCcw, ScanLine } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { fileToDataUrl, useCameraStream } from '@/shared/device/camera';
import { useQrDecoder } from '@/shared/device/qr';
import { useI18n } from '@/shared/i18n/i18n';
import { cn } from '@/shared/lib/cn';
import { Button } from './Button';
import { fieldBox, labelClass } from './Field';

/**
 * Camera pieces (kit/recipes/devices.md). Both always have a fallback, so a flow never dead-ends
 * when the camera is refused, missing, or the page isn't on HTTPS:
 *   <QrScanner>    live QR decode (BarcodeDetector, else jsQR) + a typed / keyboard-wedge input
 *   <PhotoCapture> live rear camera with a shutter, else the file input (capture="environment")
 */
function Viewport({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'relative flex h-80 min-w-0 flex-col items-center justify-center gap-4 overflow-hidden rounded-xl bg-camera p-6',
        className,
      )}
    >
      {children}
    </div>
  );
}

function NoCamera({ denied, purpose }: { denied: boolean; purpose: 'qr' | 'photo' }) {
  const { t } = useI18n();
  return (
    <div data-qa="camera-unavailable" className="flex max-w-xs flex-col items-center gap-3 text-center">
      <CameraOff size={36} aria-hidden className="text-on-primary" />
      <p className="text-body font-medium break-words text-on-primary">
        {denied
          ? t('camera.denied')
          : purpose === 'photo'
            ? t('camera.unavailablePhoto')
            : t('camera.unavailable')}
      </p>
    </div>
  );
}

/** Live QR scanner + manual code entry (handheld scanners type the code and press Enter). */
export function QrScanner({
  onScan,
  active = true,
  busy,
}: {
  onScan: (raw: string) => void;
  active?: boolean;
  /** Pause decoding while the scanned code is being looked up. */
  busy?: boolean;
}) {
  const { t } = useI18n();
  const { videoRef, status } = useCameraStream(active);
  const decoder = useQrDecoder(videoRef, active && status === 'live' && !busy, onScan);
  const [manual, setManual] = useState('');
  const inputId = useId();
  const submitManual = () => {
    const v = manual.trim();
    if (!v) return;
    decoder.reset();
    onScan(v);
    setManual('');
  };
  const failed = status === 'denied' || status === 'unavailable';
  return (
    <div data-qa="qr-scanner" className="flex min-w-0 flex-col gap-4">
      <Viewport>
        <video
          ref={videoRef}
          muted
          playsInline
          aria-hidden
          className={cn('absolute inset-0 size-full object-cover', failed && 'hidden')}
        />
        {failed ? (
          <NoCamera denied={status === 'denied'} purpose="qr" />
        ) : (
          <>
            <div aria-hidden className="relative size-48 rounded-xl border-4 border-focus" />
            <p className="relative text-title font-semibold text-on-primary">{t('camera.scanQr')}</p>
          </>
        )}
      </Viewport>
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={inputId} className={labelClass}>
          {t('camera.manualLabel')}
        </label>
        <div className="flex min-w-0 gap-2">
          <input
            id={inputId}
            data-qa="qr-input"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitManual();
              }
            }}
            placeholder={t('camera.manualPlaceholder')}
            autoComplete="off"
            className={cn(fieldBox(), 'flex-1')}
          />
          <Button
            variant="secondary"
            size="icon"
            className="size-10"
            onClick={submitManual}
            disabled={!manual.trim() || busy}
            aria-label={t('camera.useCode')}
          >
            <ScanLine size={18} aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Photo capture: `value` = data URL of the photo (preview + Retake), null = camera / file input. */
export function PhotoCapture({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (dataUrl: string | null) => void;
}) {
  const { t } = useI18n();
  const { videoRef, status, capture } = useCameraStream(!value);
  const fileRef = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      onChange(await fileToDataUrl(file));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  return (
    <div data-qa="photo-capture" className="flex min-w-0 flex-col gap-4">
      <Viewport className="p-0">
        {value ? (
          <img
            data-qa="photo-preview"
            src={value}
            alt={t('camera.previewAlt')}
            className="size-full object-cover"
          />
        ) : (
          <>
            <video
              ref={videoRef}
              muted
              playsInline
              aria-label={t('camera.liveAlt')}
              className={cn('size-full object-cover', status !== 'live' && status !== 'starting' && 'hidden')}
            />
            {status === 'denied' || status === 'unavailable' ? (
              <NoCamera denied={status === 'denied'} purpose="photo" />
            ) : null}
          </>
        )}
      </Viewport>
      {failed ? (
        <p role="alert" className="text-caption text-danger">
          {t('camera.readFailed')}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        {value ? (
          <Button variant="secondary" className="flex-1 justify-center" onClick={() => onChange(null)}>
            <RotateCcw size={18} aria-hidden />
            {t('camera.retake')}
          </Button>
        ) : (
          <>
            {status === 'live' ? (
              <Button
                className="flex-1 justify-center"
                data-qa="take-photo"
                onClick={() => {
                  const shot = capture();
                  if (shot) onChange(shot);
                }}
              >
                <CameraIcon size={18} aria-hidden />
                {t('camera.takePhoto')}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              className="flex-1 justify-center"
              onClick={() => fileRef.current?.click()}
            >
              <ImageUp size={18} aria-hidden />
              {t('camera.choosePhoto')}
            </Button>
            <input
              ref={fileRef}
              data-qa="photo-file"
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              aria-label={t('camera.choosePhoto')}
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}
