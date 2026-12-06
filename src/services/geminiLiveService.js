/**
 * Cliente WebSocket nativo para a Gemini Live API (BidiGenerateContent)
 * Suporta:
 *  - gemini-4-live (conversa bidirecional por voz em tempo real com transcrição de perguntas e respostas)
 *  - gemini-4-live-translate (tradução simultânea fala-para-fala)
 *  - gemini-3.5-transcribe-live (transcrição contínua em tempo real)
 */

import { GEMINI_MODELS } from './geminiModels';

const LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

function float32ToPcm16Base64(float32Array, sourceSampleRate) {
  let samples = float32Array;
  if (sourceSampleRate && sourceSampleRate !== INPUT_SAMPLE_RATE) {
    const ratio = sourceSampleRate / INPUT_SAMPLE_RATE;
    const newLength = Math.max(1, Math.round(float32Array.length / ratio));
    const resampled = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const idx = Math.min(float32Array.length - 1, Math.round(i * ratio));
      resampled[i] = float32Array[idx];
    }
    samples = resampled;
  }

  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(len / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return float32;
}

export class GeminiLiveSession {
  constructor({
    apiKey,
    model = GEMINI_MODELS.LIVE_4,
    systemInstruction = '',
    voiceName = 'Puck',
    responseModalities = ['AUDIO'],
    translationConfig = null,
    inputAudioTranscription = null,
    outputAudioTranscription = null,
    realtimeInputConfig = null,
    onStatus = () => {},
    onTranscript = () => {},
    onInputTranscript = () => {},
    onTurnComplete = () => {},
    onInterrupted = () => {},
    onAudioLevel = () => {},
    onSpeakingChange = () => {},
    onError = () => {},
    onClose = () => {},
  }) {
    this.apiKey = apiKey;
    this.model = model;
    this.systemInstruction = systemInstruction;
    this.voiceName = voiceName;
    this.responseModalities = responseModalities;
    this.translationConfig = translationConfig;
    this.inputAudioTranscription = inputAudioTranscription;
    this.outputAudioTranscription = outputAudioTranscription;
    this.realtimeInputConfig = realtimeInputConfig;

    this.onStatus = onStatus;
    this.onTranscript = onTranscript;
    this.onInputTranscript = onInputTranscript;
    this.onTurnComplete = onTurnComplete;
    this.onInterrupted = onInterrupted;
    this.onAudioLevel = onAudioLevel;
    this.onSpeakingChange = onSpeakingChange;
    this.onError = onError;
    this.onClose = onClose;

    this.ws = null;
    this.isConnected = false;
    this.isSetupComplete = false;
    this.isMuted = false;

    this.mediaStream = null;
    this.captureContext = null;
    this.processorNode = null;
    this.sourceNode = null;

    this.playbackContext = null;
    this.activeSources = new Set();
    this.nextPlaybackTime = 0;
    this.lastLevelEmit = 0;
  }

  buildSetupPayload() {
    const generationConfig = {
      responseModalities: this.responseModalities,
    };

    if (this.responseModalities.includes('AUDIO') && !this.translationConfig) {
      generationConfig.speechConfig = {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: this.voiceName,
          },
        },
      };
    }

    if (this.translationConfig) {
      generationConfig.translationConfig = this.translationConfig;
    }

    const setup = {
      model: this.model.startsWith('models/') ? this.model : `models/${this.model}`,
      generationConfig,
    };

    if (this.systemInstruction) {
      setup.systemInstruction = {
        parts: [{ text: this.systemInstruction }],
      };
    }

    if (this.realtimeInputConfig) {
      setup.realtimeInputConfig = this.realtimeInputConfig;
    }

    if (this.inputAudioTranscription !== null) {
      setup.inputAudioTranscription = this.inputAudioTranscription;
    }

    if (this.outputAudioTranscription !== null) {
      setup.outputAudioTranscription = this.outputAudioTranscription;
    }

    return { setup };
  }

  setMuted(muted) {
    this.isMuted = Boolean(muted);
    if (this.isMuted) {
      this.onAudioLevel(0);
    }
  }

  interruptPlayback() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // noop
      }
    }
    this.activeSources.clear();
    if (this.playbackContext) {
      this.nextPlaybackTime = this.playbackContext.currentTime;
    }
    this.onSpeakingChange(false);
  }

  async connect({ startMicrophone = true } = {}) {
    if (!this.apiKey) {
      throw new Error('Chave de API Gemini não configurada.');
    }

    // Desbloqueia o AudioContext de saída imediatamente dentro do gesto de clique do usuário
    if (this.responseModalities.includes('AUDIO') && !this.playbackContext) {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.playbackContext = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
        this.nextPlaybackTime = this.playbackContext.currentTime;
        if (this.playbackContext.state === 'suspended') {
          this.playbackContext.resume().catch(() => {});
        }
      } catch (audioErr) {
        console.warn('[GeminiLiveSession] Falha ao pré-inicializar AudioContext:', audioErr);
      }
    }

    this.onStatus('connecting');
    const url = `${LIVE_WS_BASE}?key=${encodeURIComponent(this.apiKey)}`;

    await new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(url);
      this.ws = ws;

      const fail = (err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
        this.onError(err);
      };

      ws.onopen = () => {
        this.isConnected = true;
        this.onStatus('setup');
        ws.send(JSON.stringify(this.buildSetupPayload()));
      };

      ws.onmessage = async (event) => {
        try {
          const rawText =
            typeof event.data === 'string'
              ? event.data
              : event.data instanceof Blob
                ? await event.data.text()
                : event.data instanceof ArrayBuffer
                  ? new TextDecoder().decode(event.data)
                  : '';

          if (!rawText) return;
          const msg = JSON.parse(rawText);

          if (msg.setupComplete) {
            this.isSetupComplete = true;
            this.onStatus('live');
            if (!settled) {
              settled = true;
              resolve();
            }
            return;
          }

          this.handleServerMessage(msg);
        } catch (err) {
          console.warn('[GeminiLiveSession] Erro ao processar frame:', err);
        }
      };

      ws.onerror = () => {
        fail(new Error(`Falha na conexão ao vivo com ${this.model}.`));
      };

      ws.onclose = (event) => {
        this.cleanupAudio();
        this.isConnected = false;
        this.isSetupComplete = false;
        this.onStatus('closed');
        const closeDetail = event.reason
          ? `${event.reason} (código ${event.code})`
          : `Conexão Live encerrada (código ${event.code})`;

        if (!settled) {
          settled = true;
          reject(new Error(closeDetail));
        } else if (event.code !== 1000) {
          console.warn('[GeminiLiveSession] WebSocket fechado inesperadamente:', closeDetail);
          this.onError(new Error(closeDetail));
        }
        this.onClose(event);
      };
    });

    if (startMicrophone) {
      await this.startMicrophone();
    }
  }

  handleServerMessage(msg) {
    const serverContent = msg.serverContent;
    if (!serverContent) return;

    if (serverContent.interrupted) {
      this.interruptPlayback();
      this.onInterrupted();
    }

    // Transcrição do áudio falado pelo usuário (pergunta)
    if (serverContent.inputTranscription?.text) {
      this.onInputTranscript(serverContent.inputTranscription.text);
    }

    // Transcrição do áudio falado pelo Gemini (resposta)
    if (serverContent.outputTranscription?.text) {
      this.onTranscript(serverContent.outputTranscription.text, { isOutputAudioTranscript: true });
    }

    const parts = serverContent.modelTurn?.parts || [];
    for (const part of parts) {
      if (part.text && !part.thought) {
        this.onTranscript(part.text, { isOutputAudioTranscript: false });
      }
      if (part.inlineData?.data && part.inlineData?.mimeType?.startsWith('audio/')) {
        this.playPcmChunk(part.inlineData.data);
      }
    }

    if (serverContent.turnComplete) {
      this.onTurnComplete();
    }
  }

  playPcmChunk(base64Pcm) {
    try {
      if (!this.playbackContext) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.playbackContext = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
        this.nextPlaybackTime = this.playbackContext.currentTime;
      }

      if (this.playbackContext.state === 'suspended') {
        this.playbackContext.resume();
      }

      const float32 = base64Pcm16ToFloat32(base64Pcm);
      if (float32.length === 0) return;

      const audioBuffer = this.playbackContext.createBuffer(1, float32.length, OUTPUT_SAMPLE_RATE);
      audioBuffer.getChannelData(0).set(float32);

      const source = this.playbackContext.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(this.playbackContext.destination);

      this.activeSources.add(source);
      this.onSpeakingChange(true);

      source.onended = () => {
        this.activeSources.delete(source);
        if (this.activeSources.size === 0) {
          this.onSpeakingChange(false);
        }
      };

      const now = this.playbackContext.currentTime;
      const startAt = Math.max(now, this.nextPlaybackTime);
      source.start(startAt);
      this.nextPlaybackTime = startAt + audioBuffer.duration;
    } catch (err) {
      console.warn('[GeminiLiveSession] Erro ao reproduzir chunk PCM:', err);
    }
  }

  async startMicrophone() {
    if (this.mediaStream) return;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.mediaStream = stream;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    this.captureContext = ctx;

    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(4096, 1, 1);

    processor.onaudioprocess = (event) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isSetupComplete) return;
      if (this.isMuted) return;

      const inputData = event.inputBuffer.getChannelData(0);

      // Calcula nível RMS para animar o indicador de voz ao vivo
      const now = Date.now();
      if (now - this.lastLevelEmit > 80) {
        let sum = 0;
        for (let i = 0; i < inputData.length; i++) {
          sum += inputData[i] * inputData[i];
        }
        const rms = Math.min(1, Math.sqrt(sum / inputData.length) * 4.5);
        this.lastLevelEmit = now;
        this.onAudioLevel(rms);
      }

      const base64Pcm = float32ToPcm16Base64(inputData, ctx.sampleRate);
      // Formato oficial da Gemini Live API v1beta para Gemini 3.1+ / Gemini 4 Live:
      // usa `realtimeInput.audio` (substituindo `mediaChunks`, rejeitado com código 1007)
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}`,
              data: base64Pcm,
            },
          },
        })
      );
    };

    // Roteia para um GainNode silenciado (gain = 0) para evitar retorno acústico do microfone
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);
    this.sourceNode = source;
    this.processorNode = processor;
    this.silentGainNode = silentGain;
  }

  sendText(text) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isSetupComplete) return;
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          text: String(text),
        },
      })
    );
  }

  cleanupAudio() {
    try {
      this.interruptPlayback();
      if (this.processorNode) {
        this.processorNode.disconnect();
        this.processorNode = null;
      }
      if (this.silentGainNode) {
        this.silentGainNode.disconnect();
        this.silentGainNode = null;
      }
      if (this.sourceNode) {
        this.sourceNode.disconnect();
        this.sourceNode = null;
      }
      if (this.captureContext) {
        this.captureContext.close().catch(() => {});
        this.captureContext = null;
      }
      if (this.mediaStream) {
        this.mediaStream.getTracks().forEach((t) => t.stop());
        this.mediaStream = null;
      }
      if (this.playbackContext) {
        this.playbackContext.close().catch(() => {});
        this.playbackContext = null;
      }
      this.nextPlaybackTime = 0;
      this.onAudioLevel(0);
      this.onSpeakingChange(false);
    } catch (e) {
      console.warn('[GeminiLiveSession] Erro ao limpar áudio:', e);
    }
  }

  disconnect() {
    this.cleanupAudio();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
          this.ws.close(1000, 'Session ended by user');
        }
      } catch {
        // noop
      }
      this.ws = null;
    }
    this.isConnected = false;
    this.isSetupComplete = false;
  }
}

export function createLiveVoiceSession(options) {
  return new GeminiLiveSession({
    ...options,
    model: GEMINI_MODELS.LIVE_4,
    responseModalities: options.responseModalities || ['AUDIO'],
    inputAudioTranscription: options.inputAudioTranscription ?? {},
    outputAudioTranscription: options.outputAudioTranscription ?? {},
  });
}

export function createLiveTranslateSession({ targetLanguageCode = 'en', ...options }) {
  return new GeminiLiveSession({
    ...options,
    model: GEMINI_MODELS.LIVE_TRANSLATE_4,
    responseModalities: ['AUDIO'],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    translationConfig: {
      targetLanguageCode,
      echoTargetLanguage: false,
    },
    systemInstruction:
      options.systemInstruction ||
      `You are a real-time educational interpreter. Translate speech faithfully and naturally into ${targetLanguageCode}.`,
  });
}

export function createLiveTranscriptionSession(options) {
  return new GeminiLiveSession({
    ...options,
    model: GEMINI_MODELS.TRANSCRIBE_LIVE_35,
    responseModalities: ['TEXT'],
    realtimeInputConfig: {
      automaticActivityDetection: { disabled: false },
    },
    inputAudioTranscription: {
      mode: 'SMART',
    },
  });
}
