// Simgeler: lucide (ISC lisansı) — yalnız kullanılanlar pakete girer
import {
  FolderOpen, Save, Printer, Undo2, Redo2, MousePointer2, Hand, ZoomIn, ZoomOut, Search, ChevronLeft, ChevronRight,
  ChevronUp, ChevronDown, ChevronsLeft, ChevronsRight, PanelLeft, PanelRight, Layers, Bookmark, Paperclip, Files,
  MessageSquare, Highlighter, Underline, Strikethrough, StickyNote, PenLine, Square, Circle, MoveRight, Minus, Type,
  Stamp, Image, Signature, FileText, FilePlus, FileOutput, Scissors, Combine, RotateCw, RotateCcw, Trash2, Crop,
  Lock, Unlock, EyeOff, Shrink, Droplets, Hash, X, Plus, Sun, Moon, Maximize, Minimize, FileImage, FileType,
  FileSpreadsheet, Presentation, ScanText, PenTool, ClipboardCheck, ListChecks, TextCursorInput, CheckSquare,
  CircleDot, ChevronDownSquare, Calendar, ShieldCheck, Copy, Clipboard, Settings, Info, Home, Columns2,
  BookOpen, ScrollText, FileDown, FileUp, Wrench, Edit3, Eraser, Pipette, Spline, Pencil, Check, MoreHorizontal,
  ArrowDownUp, Replace, Grid2x2, LayoutGrid, Heading, Paintbrush, ScanLine, FileSearch, Languages, Fingerprint,
  KeyRound, FileLock2, FileCheck2, Download, Upload, Link, Eye, SquareDashed, Triangle, Highlighter as Hl,
} from 'lucide';

const MAP = {
  open: FolderOpen, save: Save, print: Printer, undo: Undo2, redo: Redo2, select: MousePointer2, hand: Hand,
  zoomIn: ZoomIn, zoomOut: ZoomOut, search: Search, left: ChevronLeft, right: ChevronRight, up: ChevronUp,
  down: ChevronDown, first: ChevronsLeft, last: ChevronsRight, panelLeft: PanelLeft, panelRight: PanelRight,
  layers: Layers, bookmark: Bookmark, attach: Paperclip, pages: Files, comment: MessageSquare, highlight: Highlighter,
  underline: Underline, strike: Strikethrough, note: StickyNote, pen: PenLine, rect: Square, ellipse: Circle,
  arrow: MoveRight, line: Minus, text: Type, stamp: Stamp, image: Image, sign: Signature, file: FileText,
  filePlus: FilePlus, export: FileOutput, split: Scissors, combine: Combine, rotateCw: RotateCw, rotateCcw: RotateCcw,
  trash: Trash2, crop: Crop, lock: Lock, unlock: Unlock, redact: EyeOff, compress: Shrink, watermark: Droplets,
  hash: Hash, x: X, plus: Plus, sun: Sun, moon: Moon, maximize: Maximize, minimize: Minimize, fileImage: FileImage,
  fileType: FileType, fileSheet: FileSpreadsheet, filePpt: Presentation, ocr: ScanText, penTool: PenTool,
  fill: ClipboardCheck, forms: ListChecks, field: TextCursorInput, checkbox: CheckSquare, radio: CircleDot,
  combo: ChevronDownSquare, date: Calendar, shield: ShieldCheck, copy: Copy, paste: Clipboard, settings: Settings,
  info: Info, home: Home, split2: Columns2, book: BookOpen, scroll: ScrollText, fileDown: FileDown, fileUp: FileUp,
  tools: Wrench, edit: Edit3, eraser: Eraser, pipette: Pipette, squiggly: Spline, pencil: Pencil, check: Check,
  more: MoreHorizontal, reorder: ArrowDownUp, replace: Replace, grid: Grid2x2, gridLarge: LayoutGrid, header: Heading,
  background: Paintbrush, scan: ScanLine, findFile: FileSearch, lang: Languages, cert: Fingerprint, key: KeyRound,
  fileLock: FileLock2, fileCheck: FileCheck2, download: Download, upload: Upload, link: Link, eye: Eye,
  whiteout: SquareDashed, polygon: Triangle, hl: Hl,
};

function toSvg(node, size) {
  const kids = node.map(([tag, attrs]) => '<' + tag + Object.entries(attrs).map(([k, v]) => ` ${k}="${v}"`).join('') + '/>').join('');
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${kids}</svg>`;
}
const memo = {};
export function ic(name, size = 18) {
  const k = name + ':' + size;
  if (!memo[k]) { const n = MAP[name]; memo[k] = n ? toSvg(n, size) : ''; }
  return memo[k];
}
