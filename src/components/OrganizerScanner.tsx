import jsQR from 'jsqr';
import { Camera, CameraOff, CheckCircle2, Search, ShieldAlert, XCircle } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';

interface OrganizerScannerProps {
  token: string | null;
  onAuthExpired?: () => void;
}

export const OrganizerScanner: React.FC<OrganizerScannerProps> = ({ token, onAuthExpired }) => {
  const [manualCode, setManualCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [scanResult, setScanResult] = useState<{
    success: boolean;
    message: string;
    ticket?: any;
  } | null>(null);
  const [recentScans, setRecentScans] = useState<any[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const handleScanSubmit = useCallback(
    async (codeToSubmit: string) => {
      const trimmed = codeToSubmit.trim();
      if (!trimmed || !token) return;

      setLoading(true);
      busyRef.current = true;
      setScanResult(null);

      try {
        const res = await fetch('/api/tickets/validate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ ticket_data: trimmed }),
        });

        if (res.status === 401) {
          stopCamera();
          onAuthExpired?.();
          setScanResult({
            success: false,
            message: 'Your session expired. Sign in again to keep scanning.',
          });
          return;
        }

        const data = await res.json().catch(() => ({
          success: false,
          message: 'Unexpected response from server.',
        }));
        setScanResult(data);

        setRecentScans((prev) => [
          {
            code: trimmed.length > 36 ? `${trimmed.slice(0, 33)}...` : trimmed,
            result: data,
            timestamp: new Date().toLocaleTimeString(),
          },
          ...prev.slice(0, 9),
        ]);

        if (data.success) {
          setManualCode('');
        }
      } catch (err: any) {
        setScanResult({
          success: false,
          message: `Network error: ${err.message || 'Could not reach validation server.'}`,
        });
      } finally {
        setLoading(false);
        setTimeout(() => {
          busyRef.current = false;
        }, 1200);
      }
    },
    [token, onAuthExpired, stopCamera]
  );

  useEffect(() => {
    if (!cameraActive) return;

    const scanFrame = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA && !busyRef.current) {
        const width = video.videoWidth;
        const height = video.videoHeight;
        if (width > 0 && height > 0) {
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, width, height);
            const imageData = ctx.getImageData(0, 0, width, height);
            const decoded = jsQR(imageData.data, width, height, {
              inversionAttempts: 'dontInvert',
            });
            if (decoded?.data) {
              const now = Date.now();
              const isRepeat =
                decoded.data === lastScannedRef.current.code && now - lastScannedRef.current.at < 4000;
              if (!isRepeat) {
                lastScannedRef.current = { code: decoded.data, at: now };
                handleScanSubmit(decoded.data);
              }
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(scanFrame);
    };

    rafRef.current = requestAnimationFrame(scanFrame);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraActive, handleScanSubmit]);

  const startCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not available in this browser. Enter ticket numbers manually below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {
            setCameraError('Could not start camera preview. Try again or enter the code manually.');
          });
        }
      });
    } catch (err: any) {
      stopCamera();
      if (err?.name === 'NotAllowedError') {
        setCameraError('Camera permission denied. Enable camera access or enter ticket numbers manually.');
      } else if (err?.name === 'NotFoundError') {
        setCameraError('No camera detected on this device. Enter ticket numbers manually.');
      } else {
        setCameraError('Unable to open camera. Enter ticket numbers manually.');
      }
    }
  };

  return (
    <section className="space-y-6 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-bold text-[var(--text)]">
            Door check-in scanner
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            Scan guest QR passes with your camera or type a ticket number below.
          </p>
        </div>

        <button
          type="button"
          onClick={cameraActive ? stopCamera : startCamera}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] px-4 py-2 text-sm font-semibold transition-colors duration-150 ${
            cameraActive
              ? 'bg-[var(--danger-soft)] text-[var(--danger)] hover:opacity-90'
              : 'bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
          }`}
        >
          {cameraActive ? (
            <CameraOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Camera className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{cameraActive ? 'Stop camera' : 'Start camera'}</span>
        </button>
      </div>

      {cameraError && (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]"
        >
          {cameraError}
        </div>
      )}

      {cameraActive && (
        <div className="relative mx-auto max-w-md overflow-hidden rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--text)]">
          <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-10">
            <div className="h-full w-full rounded-[var(--radius-md)] border-2 border-white/90" />
          </div>
          <p className="bg-[#0C1421]/85 px-4 py-2.5 text-center text-sm font-medium text-white">
            Hold the QR code steady inside the frame
          </p>
        </div>
      )}
      <canvas ref={canvasRef} className="hidden" />

      <div className="space-y-2">
        <label
          htmlFor="manual-ticket-code"
          className="block text-sm font-medium text-[var(--text)]"
        >
          Ticket number or QR payload
        </label>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              id="manual-ticket-code"
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleScanSubmit(manualCode)}
              placeholder="TKT-2026-REG-99128"
              className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] py-2.5 pl-10 pr-4 font-mono text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]"
            />
          </div>
          <button
            type="button"
            onClick={() => handleScanSubmit(manualCode)}
            disabled={loading || !manualCode.trim() || !token}
            className="min-h-[44px] rounded-[var(--radius-md)] bg-[var(--accent)] px-6 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {loading ? 'Checking...' : 'Validate'}
          </button>
        </div>
      </div>

      {scanResult && (
        <div
          role="status"
          className={`flex items-start gap-3.5 rounded-[var(--radius-md)] p-5 transition-colors duration-150 ${
            scanResult.success
              ? 'bg-[var(--success-soft)] text-[var(--success)]'
              : 'bg-[var(--danger-soft)] text-[var(--danger)]'
          }`}
        >
          {scanResult.success ? (
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          ) : (
            <XCircle className="mt-0.5 h-6 w-6 shrink-0" aria-hidden="true" />
          )}
          <div className="space-y-1">
            <h3 className="font-display text-lg font-bold text-[var(--text)]">{scanResult.message}</h3>
            {scanResult.ticket && (
              <div className="space-y-0.5 text-sm text-[var(--text)]">
                <p>
                  Pass: <span className="font-semibold">{scanResult.ticket.ticket_type_name}</span>
                </p>
                <p>
                  Holder:{' '}
                  <span className="font-semibold">
                    {scanResult.ticket.attendee_name || scanResult.ticket.customer_name}
                  </span>{' '}
                  ({scanResult.ticket.attendee_email || scanResult.ticket.customer_email})
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {recentScans.length > 0 && (
        <div className="space-y-3 pt-2">
          <h3 className="font-display text-lg font-semibold text-[var(--text)]">Recent scans</h3>
          <div className="max-h-56 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--line)]">
            <table className="w-full text-left text-sm">
              <tbody className="divide-y divide-[var(--line)]">
                {recentScans.map((s, idx) => (
                  <tr key={idx}>
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        {s.result.success ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--success)]" aria-hidden="true" />
                        ) : (
                          <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                        )}
                        <span className="truncate font-mono text-xs text-[var(--text)]">{s.code}</span>
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {s.timestamp}
                    </td>
                    <td
                      className={`px-3.5 py-2.5 text-right text-xs font-semibold ${
                        s.result.success ? 'text-[var(--success)]' : 'text-[var(--danger)]'
                      }`}
                    >
                      {s.result.success ? 'Valid' : 'Rejected'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
