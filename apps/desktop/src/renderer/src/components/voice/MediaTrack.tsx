import { useEffect, useRef } from "react";
import type { AttachableMediaTrack } from "../../lib/voice-session-manager.js";

export function VideoTrack({
  track,
  mirrored = false,
}: {
  track: AttachableMediaTrack;
  mirrored?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    track.attach(ref.current);
    const element = ref.current;
    return () => void track.detach(element);
  }, [track]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={`h-full w-full object-cover ${mirrored ? "-scale-x-100" : ""}`}
    />
  );
}

export function AudioTrack({ track }: { track: AttachableMediaTrack }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    track.attach(ref.current);
    const element = ref.current;
    return () => void track.detach(element);
  }, [track]);
  return <audio ref={ref} autoPlay />;
}
