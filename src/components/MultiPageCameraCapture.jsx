import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Camera, X, Loader2, Check, ChevronLeft, ChevronRight, Zap, ZapOff, RefreshCw, Aperture } from 'lucide-react';
import { buildMultiPagePdf } from '@/lib/multipagePdf';

/**
 * Camera-based multi-page document capture.
 *
 * Preferred path: a live in-app camera (getUserMedia) with a persistent
 * viewfinder and a framing guide, so pages can be snapped one after another
 * without leaving the app; torch and front/back switching where supported.
 * Every shot is downscaled (max 2200px long edge, JPEG) so uploads stay fast
 * and right-sized for OCR. Falls back to the device camera file-picker when
 * the live camera is unavailable or permission is denied — same end result.
 *
 * On "Complete Upload" every page is rendered into one multi-page PDF and
 * handed to onComplete, which feeds the normal AI analysis + archiving flow.
 */
const MAX_EDGE = 2200;

// Downscale an image source (video frame or file) to a compact JPEG blob.
async function toCompactPage(drawFn, srcW, srcH) {
  const scale = Math.min(1, MAX_EDGE / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale), h = Math.round(srcH * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
  drawFn(ctx, w, h);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
  return blob;
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve({ img, url }); };
    img.onerror = reject;
    img.src = url;
  });
}

export default function MultiPageCameraCapture({ onComplete }) {
  const [pages, setPages] = useState([]);
  const [mode, setMode] = useState('idle'); // idle | live | fallback
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState('');
  const [facing, setFacing] = useState('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [torchable, setTorchable] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileRef = useRef(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
  }, []);

  useEffect(() => () => stopStream(), [stopStream]);

  const startCamera = async (want = facing) => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) { setMode('fallback'); return; }
    stopStream();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: want, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
      });
      streamRef.current = stream;
      setFacing(want);
      if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}); }
      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities?.();
      setTorchable(!!caps?.torch); setTorchOn(false);
      setMode('live');
    } catch (_) {
      setMode('fallback');
      setError('Live camera unavailable — using your device camera instead.');
    }
  };

  const addPage = (blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setPages((prev) => [...prev, { id: `${Date.now()}-${prev.length}`, url, file: new File([blob], `page-${Date.now()}.jpg`, { type: 'image/jpeg' }) }]);
  };

  const snap = async () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const blob = await toCompactPage((ctx, w, h) => ctx.drawImage(v, 0, 0, w, h), v.videoWidth, v.videoHeight);
    addPage(blob);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track?.applyConstraints) return;
    try { await track.applyConstraints({ advanced: [{ torch: !torchOn }] }); setTorchOn((t) => !t); } catch (_) {}
  };

  const switchCamera = () => startCamera(facing === 'environment' ? 'user' : 'environment');

  const onFilePicked = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const { img, url } = await loadImageFromFile(f);
      const blob = await toCompactPage((ctx, w, h) => ctx.drawImage(img, 0, 0, w, h), img.naturalWidth, img.naturalHeight);
      URL.revokeObjectURL(url);
      addPage(blob);
    } catch (_) { addPage(f); } // if downscale fails, keep the original
  };

  const removePage = (id) => setPages((prev) => prev.filter((p) => p.id !== id));
  const movePage = (idx, dir) => setPages((prev) => {
    const j = idx + dir; if (j < 0 || j >= prev.length) return prev;
    const arr = [...prev]; [arr[idx], arr[j]] = [arr[j], arr[idx]]; return arr;
  });

  const completeUpload = async () => {
    if (pages.length === 0) return;
    setBuilding(true); setError('');
    try {
      const pdfFile = await buildMultiPagePdf(pages);
      pages.forEach((p) => URL.revokeObjectURL(p.url));
      stopStream();
      onComplete(pdfFile);
    } catch (_) { setError('Could not build the PDF. Please try again.'); setBuilding(false); }
  };

  return (
    <div>
      {mode === 'idle' && (
        <div className="text-center mb-6">
          <p className="text-parchment/60 text-sm mb-4 max-w-md mx-auto">
            Photograph each page of your document. Shots are combined into one multi-page PDF when you finish.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button onClick={() => startCamera()} disabled={building} className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-gradient-to-r from-[#C9913A] to-[#E8C97A] text-charcoal font-semibold hover:opacity-90 transition-opacity gold-glow disabled:opacity-50">
              <Camera size={18} /> Start Camera
            </button>
            <button onClick={() => { setMode('fallback'); fileRef.current?.click(); }} className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-[rgba(201,145,58,0.3)] text-amber-light text-sm hover:bg-[rgba(201,145,58,0.08)]">
              Use device camera
            </button>
          </div>
        </div>
      )}

      {mode === 'live' && (
        <div className="mb-6">
          <div className="relative mx-auto max-w-lg rounded-xl overflow-hidden bg-black" style={{ aspectRatio: '3 / 4' }}>
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
            {/* document framing guide */}
            <div className="absolute inset-6 border-2 border-dashed border-[rgba(232,201,122,0.7)] rounded-lg pointer-events-none" />
            <div className="absolute top-3 right-3 flex gap-2">
              {torchable && (
                <button onClick={toggleTorch} className="p-2 rounded-full bg-black/50 text-amber-light" aria-label="Toggle torch">
                  {torchOn ? <Zap size={18} /> : <ZapOff size={18} />}
                </button>
              )}
              <button onClick={switchCamera} className="p-2 rounded-full bg-black/50 text-amber-light" aria-label="Switch camera"><RefreshCw size={18} /></button>
            </div>
          </div>
          <div className="flex items-center justify-center gap-3 mt-4">
            <button onClick={snap} disabled={building} className="inline-flex items-center gap-2 px-7 py-3 rounded-full bg-gradient-to-r from-[#C9913A] to-[#E8C97A] text-charcoal font-semibold hover:opacity-90 gold-glow disabled:opacity-50">
              <Aperture size={20} /> Capture page
            </button>
            <button onClick={() => { stopStream(); setMode('idle'); }} className="px-4 py-3 rounded-lg border border-[rgba(245,236,215,0.15)] text-parchment/70 text-sm hover:bg-[rgba(245,236,215,0.05)]">Done</button>
          </div>
        </div>
      )}

      {mode === 'fallback' && (
        <div className="text-center mb-6">
          <button onClick={() => fileRef.current?.click()} disabled={building} className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-gradient-to-r from-[#C9913A] to-[#E8C97A] text-charcoal font-semibold hover:opacity-90 gold-glow disabled:opacity-50">
            <Camera size={18} /> {pages.length === 0 ? 'Capture First Page' : 'Capture Next Page'}
          </button>
          <button onClick={() => startCamera()} className="block mx-auto mt-3 text-xs text-parchment/50 hover:text-gold underline">Try the live camera instead</button>
        </div>
      )}

      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFilePicked} />

      {pages.length > 0 && (
        <>
          <p className="text-xs text-parchment/40 uppercase tracking-wider mb-3">{pages.length} page{pages.length !== 1 ? 's' : ''} captured</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {pages.map((p, idx) => (
              <div key={p.id} className="aged-card rounded-xl p-2 relative">
                <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full bg-[#0D0B0A]/80 text-xs text-gold border border-[rgba(201,145,58,0.3)]">Page {idx + 1}</span>
                <img src={p.url} alt={`page ${idx + 1}`} className="w-full h-40 object-contain rounded-lg sepia-tint" />
                <div className="flex items-center justify-between mt-2">
                  <div className="flex gap-1">
                    <button onClick={() => movePage(idx, -1)} disabled={idx === 0} className="p-1 rounded text-parchment/50 hover:text-gold disabled:opacity-30"><ChevronLeft size={14} /></button>
                    <button onClick={() => movePage(idx, 1)} disabled={idx === pages.length - 1} className="p-1 rounded text-parchment/50 hover:text-gold disabled:opacity-30"><ChevronRight size={14} /></button>
                  </div>
                  <button onClick={() => removePage(p.id)} className="p-1 rounded text-parchment/50 hover:text-red-300"><X size={14} /></button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex gap-3 mt-6">
            <button onClick={completeUpload} disabled={building} className="flex-1 py-3 rounded-lg bg-gradient-to-r from-[#C9913A] to-[#E8C97A] text-charcoal font-semibold disabled:opacity-50 hover:opacity-90 transition-opacity gold-glow flex items-center justify-center gap-2">
              {building ? <><Loader2 size={20} className="animate-spin" /> Building PDF...</> : <><Check size={18} /> Complete Upload ({pages.length} page{pages.length !== 1 ? 's' : ''})</>}
            </button>
            <button onClick={() => { setPages([]); }} disabled={building} className="px-5 py-3 rounded-lg border border-[rgba(245,236,215,0.15)] text-parchment/70 font-medium hover:bg-[rgba(245,236,215,0.05)] transition-colors disabled:opacity-50">Clear All</button>
          </div>
        </>
      )}

      {error && <p className="text-sm text-red-300/70 mt-4 text-center">{error}</p>}
    </div>
  );
}
