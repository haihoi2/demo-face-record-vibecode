import React from "react";
import { ScanFace } from "lucide-react";
import { GateStreamSource } from "../types";
import { formatGateArea, gateAreaStyle, streamScanArea } from "../utils/gateArea";

interface ScanAreaHintProps {
  stream: GateStreamSource;
  /** Faces the last scan of this stream left out because they were outside the area. */
  facesOutside?: number;
}

/**
 * The recognition boundary of one camera, for the people watching the gate:
 * a diagram of the picture with the area a face must be in to be recognised.
 * It is a diagram on purpose - the dashboard never shows a camera picture
 * (owner decision 2026-09-26); the area over a real still is in the camera
 * configuration page ("Vùng cổng"). Renders nothing when scans use the whole
 * picture, so a boundary on screen always means the scan obeys it.
 */
export const ScanAreaHint: React.FC<ScanAreaHintProps> = ({ stream, facesOutside }) => {
  const area = streamScanArea(stream);
  if (!area) return null;
  const outside = typeof facesOutside === "number" && facesOutside > 0 ? facesOutside : 0;
  return (
    <div
      id={`scan-area-${stream.id}`}
      className="flex items-start gap-2.5 p-2 rounded-md bg-slate-900 border border-emerald-700/50"
      role="group"
      aria-label={`Vùng nhận diện khuôn mặt của ${stream.label}: ${formatGateArea(area)}`}
    >
      <div
        className="relative w-28 shrink-0 aspect-video rounded-sm bg-slate-800 border border-dashed border-slate-500"
        aria-hidden="true"
        title="Khung hình camera (sơ đồ, không phải ảnh)"
      >
        <div
          className="absolute border-2 border-emerald-400 bg-emerald-400/20 flex items-center justify-center"
          style={gateAreaStyle(area)}
        >
          <ScanFace className="w-3.5 h-3.5 text-emerald-300" />
        </div>
      </div>
      <div className="min-w-0 text-[10px] leading-snug text-slate-300 space-y-0.5">
        <p className="font-bold text-emerald-300">Vùng nhận diện khuôn mặt</p>
        <p>
          Chỉ khuôn mặt nằm trong khung xanh mới được nhận diện và mở cửa. Người đứng xa hoặc ngoài khung: bước tới gần
          camera.
        </p>
        <p className="font-mono text-slate-400">{formatGateArea(area)}</p>
        {outside > 0 && (
          <p className="text-amber-300" aria-live="polite">
            Lượt quét vừa rồi: {outside} khuôn mặt nằm ngoài vùng, không xét.
          </p>
        )}
      </div>
    </div>
  );
};
