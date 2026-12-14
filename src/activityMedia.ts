/// <reference types="dom-webcodecs" />
import { ActivityRelay } from './activityRelay';
export { ActivityRelay, type RelayStatus } from './activityRelay';
import { captureScreen } from './displayCapture';
import { captureSize } from './captureGeometry';
import { effectiveBitrate, type ShareQuality } from './shareQuality';
export interface ActivityUser { id: string; name: string; avatar: string | null }
export interface RelayStream { id: string; user: ActivityUser; source?: 'camera'; video: VideoDecoderConfig; audio?: AudioDecoderConfig }
export interface RelayState { room?: { id: string; name: string; url: string }; people: ActivityUser[]; streams: RelayStream[] }
export const activityPrefix = () => new URLSearchParams(location.search).has('frame_id') ? '/.proxy' : '';
export async function activityRequest(path: string, body?: unknown) {
  const response = await fetch(`${activityPrefix()}/api/discord/${path}`, { ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000) });
  const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Não foi possível conectar.'); return data;
}
export function receiveStream(relay: ActivityRelay, stream: RelayStream, canvas: HTMLCanvasElement, audio: AudioContext | null, gain: GainNode | null, onError: (message: string) => void) {
  let waitingKey = true; let playingAt = 0; let disposed = false;
  const meter = relay.streamMeter(stream.id); meter.reset();
  const sources = new Set<AudioBufferSourceNode>();
  const context = canvas.getContext('2d');
  const video = new VideoDecoder({ output: frame => {
    if (!disposed && context) { canvas.width = frame.displayWidth; canvas.height = frame.displayHeight; context.drawImage(frame, 0, 0); meter.displayed(frame.displayWidth, frame.displayHeight); }
    frame.close();
  }, error: () => { waitingKey = true; if (!disposed) relay.send({ type: 'keyframe', id: stream.id }); } });
  video.configure(stream.video);
  let sound: AudioDecoder | undefined;
  if (stream.audio && audio && gain && typeof AudioDecoder !== 'undefined') {
    sound = new AudioDecoder({ output: data => {
      try {
        if (disposed || audio.state !== 'running') return;
        const buffer = audio.createBuffer(data.numberOfChannels, data.numberOfFrames, data.sampleRate);
        for (let channel = 0; channel < data.numberOfChannels; channel++) {
          const plane = new Float32Array(data.numberOfFrames); data.copyTo(plane, { planeIndex: channel, format: 'f32-planar' }); buffer.copyToChannel(plane, channel);
        }
        const now = audio.currentTime;
        if (playingAt < now || playingAt > now + 0.3) playingAt = now + 0.06;
        const source = audio.createBufferSource(); source.buffer = buffer; sources.add(source); source.onended = () => { sources.delete(source); source.disconnect(); }; source.connect(gain); source.start(playingAt); playingAt += buffer.duration;
      } finally { data.close(); }
    }, error: () => onError('Não foi possível reproduzir o áudio desta tela.') });
    sound.configure(stream.audio);
  }
  const resume = relay.onResume(() => {
    waitingKey = true; playingAt = 0; meter.reset();
    if (video.state !== 'closed') { video.reset(); video.configure(stream.video); }
    if (sound && sound.state !== 'closed' && stream.audio) { sound.reset(); sound.configure(stream.audio); }
    for (const source of sources) { source.stop(); source.disconnect(); } sources.clear();
  });
  const unsubscribe = relay.subscribe(stream.id, packet => {
    if (disposed) return;
    try {
      const kind = packet.getUint8(0); const key = packet.getUint8(1) === 1; const timestamp = packet.getFloat64(2);
      const data = new Uint8Array(packet.buffer, packet.byteOffset + 10, packet.byteLength - 10);
      if (kind === 1) {
        meter.received(data.byteLength);
        if (video.state === 'closed' || video.decodeQueueSize > 4) { waitingKey = true; if (video.state !== 'closed') video.reset(); relay.send({ type: 'keyframe', id: stream.id }); }
        if (waitingKey && !key) return;
        if (video.state !== 'configured') video.configure(stream.video);
        waitingKey = false; video.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data }));
      } else if (kind === 2 && sound?.state === 'configured' && sound.decodeQueueSize < 10) sound.decode(new EncodedAudioChunk({ type: 'key', timestamp, data }));
    } catch { waitingKey = true; relay.send({ type: 'keyframe', id: stream.id }); }
  });
  return () => { disposed = true; unsubscribe(); resume(); for (const source of sources) { source.stop(); source.disconnect(); } sources.clear(); if (video.state !== 'closed') video.close(); if (sound?.state !== 'closed') sound?.close(); };
}

export async function broadcastActivity(relay: ActivityRelay, quality: ShareQuality, onStop: () => void, onError: (message: string) => void, capture?: () => Promise<MediaStream>, diagnose?: (message: string) => void) {
  const Processor = (window as unknown as { MediaStreamTrackProcessor?: new (options: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: ReadableStream<VideoFrame> } }).MediaStreamTrackProcessor;
  if (typeof VideoEncoder === 'undefined' || !Processor) throw new Error('Use Chrome, Edge ou Brave no computador para transmitir.');
  const maxHeight = quality.resolution; const maxWidth = maxHeight === 1080 ? 1920 : 1280;
  // A captura precisa ser iniciada diretamente pelo clique do usuário.
  const media = await (capture ? capture() : captureScreen(quality));
  for (const track of media.getAudioTracks()) {
    track.contentHint = 'music';
    try { await track.applyConstraints({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }); } catch { /* Keep the captured audio if a browser cannot apply these optional preferences. */ }
  }
  let stopped = false; let videoEncoder: VideoEncoder | undefined; let audioEncoder: AudioEncoder | undefined;
  let audioContext: AudioContext | undefined; let reader: ReadableStreamDefaultReader<VideoFrame> | undefined; let worklet: AudioWorkletNode | undefined; let workletURL: string | undefined;

  const settings = media.getVideoTracks()[0].getSettings();
  let { width, height } = captureSize(settings.width ?? maxWidth, settings.height ?? maxHeight, quality.resolution);
  let requestKey: (() => void) | undefined;
  let audioConfig: AudioDecoderConfig | undefined;
  const stop = (notify = true) => {
    if (stopped) return; stopped = true; void reader?.cancel().catch(() => {}); media.getTracks().forEach(track => track.stop());
    if (videoEncoder?.state !== 'closed') videoEncoder?.close(); if (audioEncoder?.state !== 'closed') audioEncoder?.close();
    worklet?.disconnect(); void audioContext?.close(); if (workletURL) URL.revokeObjectURL(workletURL);
    if (requestKey && relay.onKeyframe === requestKey) {
      if (notify) relay.send({ type: 'stop' });
      relay.onKeyframe = undefined;
      relay.onBandwidthLimit = undefined;
    }
    onStop();
  };
  try {

    const config: VideoEncoderConfig = { codec: 'vp8', width, height, bitrate: effectiveBitrate(quality) * 1000000, framerate: quality.fps, latencyMode: 'realtime' };
    if (!(await VideoEncoder.isConfigSupported(config)).supported) throw new Error('Este navegador não suporta a codificação necessária para a Activity.');
    let keyRequired = true;
    let lastKey = 0;
    let lastFrame = -Infinity;
    let pendingSince: number | undefined;
    let lastInputAt = -Infinity;
    let failures: number[] = [];
    const videoTrack = media.getVideoTracks()[0];
    const recoverEncoder = (reason: string) => {
      if (stopped || videoTrack.readyState !== 'live') return;
      const now = performance.now();
      failures = failures.filter(time => now - time < 60_000);
      if (failures.length >= 2) {
        diagnose?.(reason);
        onError('O codificador falhou repetidamente. Compartilhe novamente com menos FPS ou resolução.');
        stop();
        return;
      }
      failures.push(now);
      diagnose?.(`${reason} Reiniciando o codificador (${failures.length}/2).`);
      try { configureEncoder(); }
      catch {
        onError('Não foi possível reiniciar o codificador. Compartilhe novamente.');
        stop();
      }
    };
    function configureEncoder() {
      if (videoEncoder && videoEncoder.state !== 'closed') videoEncoder.close();
      pendingSince = undefined;
      keyRequired = true;
      const encoder = new VideoEncoder({
        output: chunk => {
          if (stopped || videoEncoder !== encoder) return;
          pendingSince = undefined;
          relay.packet(1, chunk);
        },
        error: error => {
          if (videoEncoder === encoder) recoverEncoder(`Falha do codificador de vídeo (${error.name}).`);
        },
      });
      videoEncoder = encoder;
      encoder.configure({ ...config, width, height });
    }
    configureEncoder();
    let bandwidthRecoveryUsed = false;
    function reduceBitrateAfterLimit() {
      if (bandwidthRecoveryUsed || stopped || videoTrack.readyState !== 'live') return false;
      bandwidthRecoveryUsed = true;
      const reducedBitrate = Math.floor(config.bitrate! / 2);
      config.bitrate = reducedBitrate;
      try { configureEncoder(); }
      catch {
        diagnose?.('Falha ao configurar o codificador com bitrate menor.');
        return false;
      }
      diagnose?.(`Limite de tráfego atingido. Reconectando com ${reducedBitrate / 1_000_000} Mbps de vídeo.`);
      return true;
    }

    if (media.getAudioTracks().length && typeof AudioEncoder !== 'undefined') {
      const encoderConfig: AudioEncoderConfig = { codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 };
      if (!(await AudioEncoder.isConfigSupported(encoderConfig)).supported) throw new Error('Áudio Opus não suportado. Compartilhe sem som ou use outro navegador.');
      audioContext = new AudioContext({ sampleRate: 48000 }); await audioContext.resume();
      audioEncoder = new AudioEncoder({ output: chunk => relay.packet(2, chunk), error: () => onError('Falha ao codificar o som. Pare e compartilhe novamente.') }); audioEncoder.configure(encoderConfig);
      // A worklet mantém a captura de áudio ativa mesmo com a aba em segundo plano.
      const processor = `class Capture extends AudioWorkletProcessor { constructor(){super();this.frames=0;this.data=[new Float32Array(960),new Float32Array(960)];} process(inputs){const a=inputs[0];if(!a?.length)return true;let p=0;while(p<a[0].length){const n=Math.min(960-this.frames,a[0].length-p);for(let c=0;c<2;c++)this.data[c].set((a[c]||a[0]).subarray(p,p+n),this.frames);p+=n;this.frames+=n;if(this.frames===960){const data=new Float32Array(1920);data.set(this.data[0]);data.set(this.data[1],960);this.port.postMessage(data,[data.buffer]);this.frames=0;}}return true;}}registerProcessor('dscreen-capture',Capture);`;
      workletURL = URL.createObjectURL(new Blob([processor], { type: 'text/javascript' })); await audioContext.audioWorklet.addModule(workletURL);
      worklet = new AudioWorkletNode(audioContext, 'dscreen-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' }); const source = audioContext.createMediaStreamSource(new MediaStream(media.getAudioTracks())); source.connect(worklet);
      const mute = audioContext.createGain(); mute.gain.value = 0; worklet.connect(mute).connect(audioContext.destination);
      let samples = 0; worklet.port.onmessage = event => {
        if (stopped || audioEncoder?.state !== 'configured' || audioEncoder.encodeQueueSize > 10) return;
        const data = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: 960, numberOfChannels: 2, timestamp: Math.round(samples / 48000 * 1000000), data: event.data });
        samples += 960; audioEncoder.encode(data); data.close();
      };
      audioConfig = { codec: 'opus', sampleRate: 48000, numberOfChannels: 2 };
    }
    if (stopped || videoTrack.readyState !== 'live' || relay.status === 'closed') throw new Error('A captura ou a sessão foi encerrada antes de iniciar.');
    relay.send({ type: 'start', video: { codec: 'vp8', codedWidth: width, codedHeight: height }, audio: audioConfig });
    requestKey = () => { keyRequired = true; }; relay.onKeyframe = requestKey;
    relay.onBandwidthLimit = reduceBitrateAfterLimit;
    const captureEnded = () => {
      if (stopped) return;
      diagnose?.('O navegador encerrou a captura.');
      onError('A captura foi encerrada. Escolha a tela novamente para voltar a transmitir.');
      stop();
    };
    videoTrack.addEventListener('ended', captureEnded, { once: true });
    if (videoTrack.readyState !== 'live') throw new Error('A captura foi encerrada antes de iniciar.');
    // Consome os quadros da captura; não depende de requestAnimationFrame,
    // que é suspenso quando a pessoa volta para o Discord.
    reader = new Processor({ track: media.getVideoTracks()[0], maxBufferSize: 1 }).readable.getReader();
    const readFrames = async () => {
      while (!stopped) {
        const { value: input, done } = await reader!.read();
        if (done || !input) break;
        try {
          const now = performance.now();
          if (!relay.isConnected || now - lastInputAt > 3000) pendingSince = undefined;
          lastInputAt = now;
          if (!relay.isConnected) continue;
          if (pendingSince !== undefined && now - pendingSince > 5000) recoverEncoder('O codificador ficou sem produzir vídeo.');
          const time = input.timestamp / 1000;
          if (time - lastFrame < 1000 / quality.fps - 1 || videoEncoder?.state !== 'configured' || videoEncoder.encodeQueueSize > 2 || relay.socket.bufferedAmount > 500000) continue;
          lastFrame = time;
          const size = captureSize(input.displayWidth, input.displayHeight, quality.resolution);
          if (size.width !== width || size.height !== height) {
            width = size.width; height = size.height;
            videoEncoder.reset(); videoEncoder.configure({ ...config, width, height }); pendingSince = undefined;
            relay.send({ type: 'start', video: { codec: 'vp8', codedWidth: width, codedHeight: height }, audio: audioConfig });
            keyRequired = true;
          }
          // WebCodecs scales the captured frame to the configured dimensions.
          // Avoid a canvas round trip and an extra VideoFrame for every frame.
          const keyFrame = keyRequired || time - lastKey > 2000;
          try { videoEncoder.encode(input, { keyFrame }); }
          catch (error) {
            recoverEncoder(`Falha ao enviar quadro ao codificador (${error instanceof Error ? error.name : 'erro desconhecido'}).`);
            continue;
          }
          pendingSince ??= now;
          if (keyFrame) { keyRequired = false; lastKey = time; }
        } finally { input.close(); }
      }
      captureEnded();
    };
    void readFrames().catch(error => {
      if (stopped) return;
      diagnose?.(`Falha ao processar a captura (${error instanceof Error ? error.name : 'erro desconhecido'}).`);
      onError('A captura foi interrompida. Compartilhe novamente.');
      stop();
    });
    return { stop, media, restore: () => { if (!stopped) { relay.onKeyframe = requestKey; relay.onBandwidthLimit = reduceBitrateAfterLimit; keyRequired = true; relay.send({ type: 'start', video: { codec: 'vp8', codedWidth: width, codedHeight: height }, audio: audioConfig }); } } };
  } catch (error) { stop(); throw error; }
}




