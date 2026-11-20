// Ícones inline.
//
// A versão original importava de 'lucide-react'. Como o app é distribuído como
// um arquivo só, os ícones que ele usa vivem aqui — mesmo traço (24x24, stroke
// 2, pontas arredondadas), sem dependência externa.

import React from 'react';

export function Icon({ size, children, style }) {
    return (React.createElement("svg", { width: size || 16, height: size || 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", style: style }, children));
}
export function FileText({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" }),
    React.createElement("line", { x1: "8", y1: "13", x2: "16", y2: "13" }),
    React.createElement("line", { x1: "8", y1: "17", x2: "16", y2: "17" })); }
export function StickyNote({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M4 4h16v11l-5 5H4z" }),
    React.createElement("path", { d: "M15 20v-4a1 1 0 0 1 1-1h4" })); }
export function LayoutGrid({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("rect", { x: "3", y: "3", width: "7", height: "7" }),
    React.createElement("rect", { x: "14", y: "3", width: "7", height: "7" }),
    React.createElement("rect", { x: "3", y: "14", width: "7", height: "7" }),
    React.createElement("rect", { x: "14", y: "14", width: "7", height: "7" })); }
export function Highlighter({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M5 19l3-3 9-9-3-3-9 9-3 3z" }),
    React.createElement("line", { x1: "14", y1: "4", x2: "20", y2: "10" })); }
export function Slash({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("line", { x1: "19", y1: "5", x2: "5", y2: "19" })); }
export function ArrowUpRight({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("line", { x1: "7", y1: "17", x2: "17", y2: "7" }),
    React.createElement("polyline", { points: "7 7 17 7 17 17" })); }
export function Circle({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("circle", { cx: "12", cy: "12", r: "9" })); }
export function X({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("line", { x1: "18", y1: "6", x2: "6", y2: "18" }),
    React.createElement("line", { x1: "6", y1: "6", x2: "18", y2: "18" })); }
export function Pin({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("circle", { cx: "12", cy: "9", r: "5" }),
    React.createElement("line", { x1: "12", y1: "14", x2: "12", y2: "21" })); }
export function Maximize({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M8 3H5a2 2 0 0 0-2 2v3" }),
    React.createElement("path", { d: "M16 3h3a2 2 0 0 1 2 2v3" }),
    React.createElement("path", { d: "M8 21H5a2 2 0 0 1-2-2v-3" }),
    React.createElement("path", { d: "M16 21h3a2 2 0 0 0 2-2v-3" })); }
export function Bold({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M7 4h6a3.5 3.5 0 0 1 0 7H7z" }),
    React.createElement("path", { d: "M7 11h7a3.5 3.5 0 0 1 0 7H7z" })); }
export function Italic({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("line", { x1: "14", y1: "4", x2: "10", y2: "4" }),
    React.createElement("line", { x1: "14", y1: "20", x2: "5", y2: "20" }),
    React.createElement("line", { x1: "15", y1: "4", x2: "9", y2: "20" })); }
export function Minus({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("line", { x1: "5", y1: "12", x2: "19", y2: "12" })); }
export function Search({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("circle", { cx: "11", cy: "11", r: "7" }),
    React.createElement("line", { x1: "21", y1: "21", x2: "16.5", y2: "16.5" })); }
export function RotateCw({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M20 12a8 8 0 1 1-3-6.3" }),
    React.createElement("polyline", { points: "20 3 20 8 15 8" })); }
export function Star({ size, style, fill, stroke }) { return (React.createElement("svg", { width: size || 16, height: size || 16, viewBox: "0 0 24 24", fill: fill || 'none', stroke: stroke || 'currentColor', strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", style: style },
    React.createElement("polygon", { points: "12 2 15 9 22 9.5 17 14.5 18.5 22 12 18 5.5 22 7 14.5 2 9.5 9 9" }))); }
export function Layers({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("polygon", { points: "12 2 2 8 12 14 22 8 12 2" }),
    React.createElement("polyline", { points: "2 14 12 20 22 14" })); }
export function Brain({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5h3z" }),
    React.createElement("path", { d: "M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5h-3z" })); }
export function ArrowLeft({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("line", { x1: "19", y1: "12", x2: "5", y2: "12" }),
    React.createElement("polyline", { points: "12 19 5 12 12 5" })); }
export function ChevronLeft({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("polyline", { points: "15 18 9 12 15 6" })); }
export function ChevronRight({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("polyline", { points: "9 18 15 12 9 6" })); }
export function Plus({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("line", { x1: "12", y1: "5", x2: "12", y2: "19" }),
    React.createElement("line", { x1: "5", y1: "12", x2: "19", y2: "12" })); }
export function Square({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("rect", { x: "4", y: "4", width: "16", height: "16", rx: "2" })); }
export function Triangle({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("polygon", { points: "12 3 22 20 2 20" })); }
export function Type({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("polyline", { points: "4 7 4 4 20 4 20 7" }),
    React.createElement("line", { x1: "9", y1: "20", x2: "15", y2: "20" }),
    React.createElement("line", { x1: "12", y1: "4", x2: "12", y2: "20" })); }
export function Trash2({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("polyline", { points: "3 6 5 6 21 6" }),
    React.createElement("path", { d: "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" }),
    React.createElement("line", { x1: "10", y1: "11", x2: "10", y2: "17" }),
    React.createElement("line", { x1: "14", y1: "11", x2: "14", y2: "17" })); }
export function Settings2({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("line", { x1: "4", y1: "6", x2: "20", y2: "6" }),
    React.createElement("circle", { cx: "9", cy: "6", r: "2", fill: "currentColor", stroke: "none" }),
    React.createElement("line", { x1: "4", y1: "12", x2: "20", y2: "12" }),
    React.createElement("circle", { cx: "15", cy: "12", r: "2", fill: "currentColor", stroke: "none" }),
    React.createElement("line", { x1: "4", y1: "18", x2: "20", y2: "18" }),
    React.createElement("circle", { cx: "9", cy: "18", r: "2", fill: "currentColor", stroke: "none" })); }
export function LogOut({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" }),
    React.createElement("polyline", { points: "16 17 21 12 16 7" }),
    React.createElement("line", { x1: "21", y1: "12", x2: "9", y2: "12" })); }

// Ícones da sincronização (não existiam na versão anterior).
export function Cloud({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M17.5 19a4.5 4.5 0 0 0 .5-8.98 6 6 0 0 0-11.66-1.5A4 4 0 0 0 6.5 19z" })); }
export function CloudOff({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M17.5 19a4.5 4.5 0 0 0 2.2-8.42 6 6 0 0 0-8.1-4.32" }),
    React.createElement("path", { d: "M6.6 8.5A4.5 4.5 0 0 0 6.5 19h8" }),
    React.createElement("line", { x1: "2", y1: "2", x2: "22", y2: "22" })); }
export function Check({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("polyline", { points: "20 6 9 17 4 12" })); }
export function History({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M3 12a9 9 0 1 0 3-6.7L3 8" }),
    React.createElement("polyline", { points: "3 3 3 8 8 8" }),
    React.createElement("polyline", { points: "12 7 12 12 15.5 14" })); }
export function Bug({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("rect", { x: "8", y: "6", width: "8", height: "14", rx: "4" }),
    React.createElement("path", { d: "M8 10H4M8 15H3M16 10h4M16 15h5M9 6l-1.5-2M15 6l1.5-2" })); }
export function Calendar({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("rect", { x: "3", y: "5", width: "18", height: "16", rx: "2" }),
    React.createElement("line", { x1: "3", y1: "10", x2: "21", y2: "10" }),
    React.createElement("line", { x1: "8", y1: "3", x2: "8", y2: "7" }),
    React.createElement("line", { x1: "16", y1: "3", x2: "16", y2: "7" })); }
export function Clock({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("circle", { cx: "12", cy: "12", r: "9" }),
    React.createElement("polyline", { points: "12 7 12 12 15.5 14" })); }
export function Flag({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M5 21V4h13l-2.5 4L18 12H5" })); }
export function Pen({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M3 21l1-4L16 5l3 3L7 20z" }),
    React.createElement("path", { d: "M14 7l3 3" })); }
export function Download({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M12 3v12" }),
    React.createElement("polyline", { points: "7 11 12 16 17 11" }),
    React.createElement("path", { d: "M4 20h16" })); }
export function MessageSquare({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M4 4h16v12H9l-5 4z" })); }
export function Sparkles({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" }),
    React.createElement("path", { d: "M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" })); }
export function ExternalLink({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M14 4h6v6" }),
    React.createElement("line", { x1: "10", y1: "14", x2: "20", y2: "4" }),
    React.createElement("path", { d: "M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" })); }
export function FileUp({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" }),
    React.createElement("polyline", { points: "9 14 12 11 15 14" }),
    React.createElement("line", { x1: "12", y1: "11", x2: "12", y2: "18" })); }
// linha do tempo: a linha com dois marcos e uma haste
export function LinhaTempo({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("line", { x1: "2", y1: "14", x2: "22", y2: "14" }),
    React.createElement("circle", { cx: "7", cy: "14", r: "2" }),
    React.createElement("circle", { cx: "16", cy: "14", r: "2" }),
    React.createElement("line", { x1: "16", y1: "12", x2: "16", y2: "6" }),
    React.createElement("line", { x1: "13", y1: "6", x2: "19", y2: "6" })); }
export function Pincel({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M18.4 3.6a2 2 0 0 1 2.8 2.8L12 15.6 9.2 12.8z" }),
    React.createElement("path", { d: "M8.5 13.5c-2 0-3.5 1.5-3.5 3.5 0 1.2-.8 2.2-2 2.5 1 .9 2.4 1.5 4 1.5 2.8 0 4.5-1.9 4.5-4.5z" })); }
export function Borracha({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M7 21l-4-4a2 2 0 0 1 0-2.8L13.2 4a2 2 0 0 1 2.8 0l5 5a2 2 0 0 1 0 2.8L12 21z" }),
    React.createElement("line", { x1: "8.5", y1: "9", x2: "16", y2: "16.5" }),
    React.createElement("line", { x1: "7", y1: "21", x2: "21", y2: "21" })); }
export function Inverter({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("polyline", { points: "8 7 12 3 16 7" }),
    React.createElement("polyline", { points: "8 17 12 21 16 17" }),
    React.createElement("line", { x1: "12", y1: "3", x2: "12", y2: "21" })); }
// prova: prancheta com um visto
export function Prancheta({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("rect", { x: "5", y: "4", width: "14", height: "17", rx: "2" }),
    React.createElement("path", { d: "M9 4V3h6v1" }),
    React.createElement("polyline", { points: "9 13 11 15 15 10" })); }
export function Sino({ size, style }) { return React.createElement(Icon, { size: size, style: style },
    React.createElement("path", { d: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" }),
    React.createElement("path", { d: "M10.3 21a1.9 1.9 0 0 0 3.4 0" })); }
