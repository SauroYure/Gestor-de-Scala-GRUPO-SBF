'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Eraser, CheckCircle2, PenTool } from 'lucide-react';

interface SignaturePadProps {
  label: string;
  subtitle?: string;
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  disabled?: boolean;
}

export default function SignaturePad({
  label,
  subtitle,
  value,
  onChange,
  disabled = false
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasStrokeRef = useRef(false);
  const [hasSignature, setHasSignature] = useState(Boolean(value));

  // Configurar resolução HD (DPR) para traço nítido em PC, tablet e celular
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.max(window.devicePixelRatio || 1, 2);
    const width = 520;
    const height = 160;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (value && value.startsWith('data:image/')) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, width, height);
      };
      img.src = value;
      hasStrokeRef.current = true;
      setHasSignature(true);
    } else {
      hasStrokeRef.current = false;
      setHasSignature(false);
    }
  }, [value]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = 520 / rect.width;
    const scaleY = 160 / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const pt = getPoint(e);
    isDrawingRef.current = true;
    hasStrokeRef.current = true;
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    // Permite ponto único visível caso toque rápido
    ctx.lineTo(pt.x + 0.1, pt.y + 0.1);
    ctx.stroke();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    e.preventDefault();
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas || !hasStrokeRef.current) return;
    setHasSignature(true);
    onChange(canvas.toDataURL('image/png'));
  };

  const handleClear = () => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 520, 160);
    hasStrokeRef.current = false;
    setHasSignature(false);
    onChange(null);
  };

  return (
    <div className="rounded-xl bg-[#11161D] border border-[#252B35] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5 uppercase tracking-wide">
            <PenTool className="w-3.5 h-3.5 text-[#00C781]" />
            <span>{label}</span>
          </div>
          {subtitle && <p className="text-[10.5px] text-[#9CA3AF] mt-0.5">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-2">
          {hasSignature ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#00C781]/15 text-[#00C781] border border-[#00C781]/35">
              <CheckCircle2 className="w-3 h-3" />
              Assinado
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-[#0D1117] text-[#9CA3AF] border border-[#252B35]">
              Pendente
            </span>
          )}

          {!disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#9CA3AF] hover:text-[#FF5252] bg-[#0D1117] hover:bg-[#E31B23]/10 border border-[#252B35] hover:border-[#E31B23]/40 transition"
              title="Limpar assinatura"
            >
              <Eraser className="w-3 h-3" />
              Limpar
            </button>
          )}
        </div>
      </div>

      <div className="relative rounded-xl overflow-hidden border-2 border-dashed border-[#3E4756] bg-white">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onPointerLeave={finishStroke}
          style={{ touchAction: 'none' }}
          className={`w-full h-[140px] sm:h-[155px] block select-none ${
            disabled ? 'cursor-not-allowed opacity-85' : 'cursor-crosshair'
          }`}
        />
        {!hasSignature && !disabled && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="text-xs text-gray-400 font-medium select-none">
              Assine aqui com o mouse ou o dedo
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
