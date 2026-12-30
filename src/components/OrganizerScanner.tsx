import jsQR from 'jsqr';
import { Camera, CameraOff, CheckCircle, QrCode, Search, ShieldAlert, XCircle } from 'lucide-react';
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
            message: 'Your session expired. Please sign in again.',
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
      setCameraError('Camera access is not supported in this browser. Use manual ticket entry below.');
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
            setCameraError('Could not start video preview. Tap Start Camera again or enter the code manually.');
          });
        }
      });
    } catch (err: any) {
      stopCamera();
      if (err?.name === 'NotAllowedError') {
        setCameraError('Camera permission was denied. Allow camera access in browser settings or enter ticket numbers manually.');
      } else if (err?.name === 'NotFoundError') {
        setCameraError('No camera detected on this device. Use manual ticket entry below.');
      } else {
        setCameraError('Unable to open camera. Use manual ticket entry below.');
      }
    }
  };

  return (
    <div className="space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
        <div className="flex items-center space-x-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-teal-200 bg-teal-50 text-teal-700">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-zinc-950">Ticket Check-In Scanner</h2>
            <p className="text-xs text-zinc-600">Use your device camera to scan QR passes or enter ticket numbers manually</p>
          </div>
        </div>

        <button
          type="button"
          onClick={cameraActive ? stopCamera : startCamera}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            cameraActive
              ? 'border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
              : 'bg-teal-700 text-white hover:bg-teal-800'
          }`}
        >
          {cameraActive ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
          <span>{cameraActive ? 'Stop Camera' : 'Start Camera'}</span>
        </button>
      </div>

      {/* Camera error banner */}
      {cameraError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {cameraError}
        </div>
      )}

      {/* Live Camera Viewport */}
      {cameraActive && (
        <div className="relative mx-auto max-w-md overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950">
          <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-10">
            <div className="h-full w-full rounded-xl border-2 border-teal-400/90 shadow-[0_0_0_9999px_rgba(9,9,11,0.35)]" />
          </div>
          <p className="absolute bottom-3 left-0 right-0 text-center text-xs font-medium text-white drop-shadow">
            Hold the attendee QR code steady inside the frame
          </p>
        </div>
      )}
      <canvas ref={canvasRef} className="hidden" />

      {/* Manual Input Search Box */}
      <div className="space-y-2.5">
        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-700">
          Manual Code / Ticket Number
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleScanSubmit(manualCode)}
              placeholder="e.g. TKT-2026-REG-99128 or QR payload"
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-3 pl-10 pr-4 font-mono text-sm text-zinc-950 placeholder:text-zinc-500 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => handleScanSubmit(manualCode)}
            disabled={loading || !manualCode.trim() || !token}
            className="rounded-lg bg-teal-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50"
          >
            {loading ? 'Checking...' : 'Validate'}
          </button>
        </div>
      </div>

      {/* Scan Feedback Banner */}
      {scanResult && (
        <div
          className={`flex items-start space-x-4 rounded-lg border p-5 transition-all duration-200 ${
            scanResult.success
              ? 'border-teal-200 bg-teal-50 text-teal-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {scanResult.success ? (
            <CheckCircle className="mt-0.5 h-7 w-7 flex-shrink-0 text-teal-700" />
          ) : (
            <XCircle className="mt-0.5 h-7 w-7 flex-shrink-0 text-rose-700" />
          )}
          <div className="space-y-1">
            <h4 className="text-base font-bold">{scanResult.message}</h4>
            {scanResult.ticket && (
              <div className="space-y-0.5 font-mono text-xs text-zinc-700">
                <p>
                  Pass Type:{' '}
                  <span className="font-semibold text-zinc-950">{scanResult.ticket.ticket_type_name}</span>
                </p>
                <p>
                  Holder:{' '}
                  <span className="font-semibold text-zinc-950">
                    {scanResult.ticket.attendee_name || scanResult.ticket.customer_name}
                  </span>{' '}
                  ({scanResult.ticket.attendee_email || scanResult.ticket.customer_email})
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Recent Scan History Log */}
      {recentScans.length > 0 && (
        <div className="space-y-3 border-t border-zinc-200 pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-700">
            Recent Gate Activity
          </h3>
          <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
            {recentScans.map((s, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs"
              >
                <div className="flex min-w-0 items-center space-x-2">
                  {s.result.success ? (
                    <CheckCircle className="h-4 w-4 flex-shrink-0 text-teal-700" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 flex-shrink-0 text-rose-700" />
                  )}
                  <span className="truncate font-mono text-zinc-800">{s.code}</span>
                </div>
                <div className="flex flex-shrink-0 items-center space-x-3 text-zinc-600">
                  <span className="tabular-nums">{s.timestamp}</span>
                  <span className={`font-semibold ${s.result.success ? 'text-teal-800' : 'text-rose-800'}`}>
                    {s.result.success ? 'VALID' : 'REJECTED'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
