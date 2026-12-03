import { useCallback, useEffect, useRef, useState } from 'react';
/** WebRTC-Signal-Nachricht eines anderen Sitzes. */
export interface VoiceSignal {
  from: number;
  payload: unknown;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  stream: MediaStream | null;
}

export function useVoice(sendRtc: (to: number, payload: unknown) => void, handlersRef: { current: ((s: VoiceSignal) => void)[] }, mySeat: number | null, activeSeats: number[]) {
  const [inCall, setInCall] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectedCount, setConnectedCount] = useState(0);
  const [remoteStreams, setRemoteStreams] = useState<Map<number, MediaStream>>(new Map());
  const connStates = useRef<Map<number, RTCPeerConnectionState>>(new Map());
  const peers = useRef<Map<number, PeerEntry>>(new Map());
  const localStream = useRef<MediaStream | null>(null);
  const iceServers = useRef<RTCIceServer[]>([]);

  const handleMessage = useCallback((sig: VoiceSignal) => {
    const data = sig.payload as { kind: string; data?: unknown };
    if (sig.from === mySeat) return;
    if (data?.kind === 'leave') {
      closePeer(sig.from);
      return;
    }
    const entry = ensurePeer(sig.from);
    if (data?.kind === 'offer') {
      void entry.pc.setRemoteDescription(data.data as RTCSessionDescriptionInit);
      void entry.pc.createAnswer().then(async (answer) => {
        await entry.pc.setLocalDescription(answer);
        sendRtc(sig.from, { kind: 'answer', data: answer });
      });
    } else if (data?.kind === 'answer') {
      void entry.pc.setRemoteDescription(data.data as RTCSessionDescriptionInit);
    } else if (data?.kind === 'candidate') {
      void entry.pc.addIceCandidate(data.data as RTCIceCandidateInit);
    }
  }, [mySeat, sendRtc]);

  const ensurePeer = useCallback((seat: number): PeerEntry => {
    const existing = peers.current.get(seat);
    if (existing) return existing;
    const pc = new RTCPeerConnection({ iceServers: iceServers.current });
    const entry: PeerEntry = { pc, stream: null };
    peers.current.set(seat, entry);
    if (localStream.current) {
      for (const track of localStream.current.getTracks()) pc.addTrack(track, localStream.current);
    }
    pc.onicecandidate = (ev) => {
      if (ev.candidate) sendRtc(seat, { kind: 'candidate', data: ev.candidate.toJSON() });
    };
    pc.ontrack = (ev) => {
      entry.stream = ev.streams[0] ?? null;
      if (entry.stream) {
        setRemoteStreams((m) => new Map(m).set(seat, entry.stream!));
      }
    };
    pc.onconnectionstatechange = () => {
      connStates.current.set(seat, pc.connectionState);
      setConnectedCount([...connStates.current.values()].filter((st) => st === 'connected').length);
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') closePeer(seat);
    };
    return entry;
  }, [sendRtc]);

  const closePeer = useCallback((seat: number) => {
    const entry = peers.current.get(seat);
    if (entry) {
      entry.pc.close();
      peers.current.delete(seat);
    }
    connStates.current.delete(seat);
    setConnectedCount([...connStates.current.values()].filter((st) => st === 'connected').length);
    setRemoteStreams((m) => {
      const next = new Map(m);
      next.delete(seat);
      return next;
    });
  }, []);

  const start = useCallback(async () => {
    if (mySeat === null) return;
    setError(null);
    // Mikrofon-Zugriff ist Browser-seitig nur im Secure Context erlaubt (HTTPS oder localhost)
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Sprachchat benötigt HTTPS – im LAN die App über https://… aufrufen (auf dem Server selbst funktioniert auch localhost).');
      return;
    }
    // ICE-Server (STUN/TURN) vom Server holen – Fallback: nur Host-Kandidaten (LAN)
    try {
      const res = await fetch('/api/rtc-config');
      if (res.ok) {
        const cfg = (await res.json()) as { iceServers?: RTCIceServer[] };
        iceServers.current = cfg.iceServers ?? [];
      }
    } catch {
      iceServers.current = [];
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setError('Mikrofon-Zugriff verweigert – bitte in den Browsereinstellungen erlauben.');
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        setError('Kein Mikrofon gefunden.');
      } else if (name === 'NotReadableError') {
        setError('Mikrofon wird von einer anderen Anwendung belegt.');
      } else {
        setError(`Sprachchat-Fehler: ${name || String(err)}`);
      }
      return;
    }
    localStream.current = stream;
    setInCall(true);
    // Teilnehmer mit höherem Sitz-Index bietet an (Mesh-Aufbau)
    for (const seat of activeSeats) {
      if (seat === mySeat) continue;
      const entry = ensurePeer(seat);
      if (seat > mySeat) {
        const offer = await entry.pc.createOffer();
        await entry.pc.setLocalDescription(offer);
        sendRtc(seat, { kind: 'offer', data: offer });
      }
    }
  }, [mySeat, activeSeats, ensurePeer, sendRtc]);

  const stop = useCallback(() => {
    for (const seat of [...peers.current.keys()]) {
      sendRtc(seat, { kind: 'leave' });
      closePeer(seat);
    }
    localStream.current?.getTracks().forEach((t) => t.stop());
    localStream.current = null;
    setInCall(false);
    setMuted(false);
    setConnectedCount(0);
  }, [closePeer, sendRtc]);

  const toggleMute = useCallback(() => {
    if (!localStream.current) return;
    const enabled = !localStream.current.getAudioTracks()[0]?.enabled;
    for (const t of localStream.current.getAudioTracks()) t.enabled = enabled;
    setMuted(!enabled);
  }, []);

  useEffect(() => {
    handlersRef.current.push(handleMessage);
    return () => {
      handlersRef.current = handlersRef.current.filter((h) => h !== handleMessage);
    };
  }, [handlersRef, handleMessage]);

  useEffect(() => {
    if (inCall) {
      for (const seat of activeSeats) {
        if (seat !== mySeat && !peers.current.has(seat) && seat > (mySeat ?? 0)) {
          void (async () => {
            const entry = ensurePeer(seat);
            const offer = await entry.pc.createOffer();
            await entry.pc.setLocalDescription(offer);
            sendRtc(seat, { kind: 'offer', data: offer });
          })();
        }
      }
    }
  }, [inCall, activeSeats, mySeat, ensurePeer, sendRtc]);

  return { inCall, muted, error, connectedCount, start, stop, toggleMute, remoteStreams };
}
