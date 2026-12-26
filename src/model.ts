export function remainingSkip(duration: number, offset: number): number {
  return Math.max(0, duration - offset);
}
export function seekTarget(current: number, duration: number, ranges: [number, number][], delta=10): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(duration) || !ranges.length) return null;
  const candidate = Math.min(duration,current+delta);
  const range = ranges.find(([start,end]) => current >= start-0.1 && current <= end+0.1);
  if (!range) return null;
  return Math.min(candidate,range[1]);
}
export interface VideoInfo { title:string;doc:string;element?:number;url:string;source:string;ended:boolean;seeking:boolean;
  currentTime: number; duration: number | null; paused: boolean; rate: number;
  width: number; height: number; seekable: [number,number][]; sourceType: string;
}
export interface Snapshot { video: VideoInfo | null; count: number; }
export interface AudioStatus {
  tabId: number | null; capturing: boolean; detecting: boolean; recording: boolean;
  context: string; rms: number; peak: number; samples: number[]; scans: number; error: string;
}
export const emptyAudio = (): AudioStatus => ({
  tabId:null,capturing:false,detecting:false,recording:false,context:'none',
  rms:0,peak:0,samples:[],scans:0,error:''
});
export interface LogEntry { time: string; kind: string; detail: string; }

