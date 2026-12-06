import { useState, useRef, useCallback } from 'react';

const DEFAULT_SETTINGS = {
  engine: 'gemini_auto', // 'gemini_auto' (3.8 Flash TTS / Lite TTS) | 'browser'
  geminiVoice: 'Puck',
  ttsQuality: 'auto', // 'auto' | 'high' | 'lite'
  voiceURI: '',
  rate: 1.1,
  pitch: 1.0
};

export function useAudioNarration(geminiService) {
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [speechChunks, setSpeechChunks] = useState([]);
  const [chunkIndex, setChunkIndex] = useState(0);
  const [speechSettings, setSpeechSettings] = useState(DEFAULT_SETTINGS);
  const utteranceRef = useRef(null);
  const audioElRef = useRef(null);
  const activeObjectUrlRef = useRef(null);

  const stopActivePlayback = useCallback(() => {
    window.speechSynthesis.cancel();
    utteranceRef.current = null;
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.src = '';
      } catch {
        // noop
      }
      audioElRef.current = null;
    }
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  const resetAudioState = useCallback(() => {
    stopActivePlayback();
    setSpeechChunks([]);
    setChunkIndex(0);
    setIsSpeaking(false);
    setIsPaused(false);
    setIsGeneratingAudio(false);
  }, [stopActivePlayback]);

  const generateAudio = useCallback((text) => {
    if (!text || !geminiService) return;
    setIsGeneratingAudio(true);
    const clean = geminiService.cleanTextForSpeech(text);
    const chunks = geminiService.sliceIntoChunks(clean, 300);
    setSpeechChunks(chunks);
    setChunkIndex(0);
    setIsGeneratingAudio(false);
  }, [geminiService]);

  const playChunkBrowser = useCallback((index, onFinishChunk) => {
    const selectVoice = (voices) => {
      if (speechSettings.voiceURI) {
        return voices.find(v => v.voiceURI === speechSettings.voiceURI) || null;
      }
      const brVoices = voices.filter(v => v.lang.includes('pt-BR') || v.lang.includes('pt_BR'));
      return brVoices.find(v =>
        v.name.includes('Google') ||
        v.name.includes('Francisca') ||
        v.name.includes('Luciana') ||
        v.name.toLowerCase().includes('female')
      ) || brVoices[0] || null;
    };

    window.speechSynthesis.cancel();
    const chunkText = speechChunks[index];
    const utterance = new SpeechSynthesisUtterance(chunkText);
    utterance.lang = 'pt-BR';

    const voices = window.speechSynthesis.getVoices();
    const chosenVoice = selectVoice(voices);
    if (chosenVoice) utterance.voice = chosenVoice;

    utterance.rate = speechSettings.rate;
    utterance.pitch = speechSettings.pitch;

    utterance.onstart = () => {
      setIsSpeaking(true);
      setIsPaused(false);
      setIsGeneratingAudio(false);
    };

    utterance.onend = () => {
      setIsSpeaking(false);
      onFinishChunk();
    };

    utterance.onerror = (e) => {
      console.error('Browser TTS Error', e);
      setIsGeneratingAudio(false);
      setIsSpeaking(false);
    };

    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  }, [speechChunks, speechSettings.pitch, speechSettings.rate, speechSettings.voiceURI]);

  const playChunk = useCallback(async (index) => {
    if (index < 0 || index >= speechChunks.length) return;

    stopActivePlayback();
    const chunkText = speechChunks[index];

    const advanceNext = () => {
      if (index < speechChunks.length - 1) {
        setChunkIndex(index + 1);
        playChunk(index + 1);
      }
    };

    const useGeminiTTS =
      speechSettings.engine !== 'browser' &&
      Boolean(geminiService?.apiKey) &&
      typeof geminiService?.generateSpeechAudioUrl === 'function';

    if (useGeminiTTS) {
      try {
        setIsGeneratingAudio(true);
        const { url } = await geminiService.generateSpeechAudioUrl(chunkText, {
          voice: speechSettings.geminiVoice || 'Aoede',
          quality: speechSettings.ttsQuality || 'auto',
        });

        activeObjectUrlRef.current = url;
        const audio = new Audio(url);
        audio.playbackRate = Math.min(2, Math.max(0.5, Number(speechSettings.rate) || 1));

        audio.onplay = () => {
          setIsGeneratingAudio(false);
          setIsSpeaking(true);
          setIsPaused(false);
        };

        audio.onended = () => {
          setIsSpeaking(false);
          if (activeObjectUrlRef.current === url) {
            URL.revokeObjectURL(url);
            activeObjectUrlRef.current = null;
          }
          advanceNext();
        };

        audio.onerror = () => {
          setIsGeneratingAudio(false);
          setIsSpeaking(false);
          playChunkBrowser(index, advanceNext);
        };

        audioElRef.current = audio;
        await audio.play();
        return;
      } catch (err) {
        console.warn('[useAudioNarration] Gemini TTS indisponível, alternando para voz do navegador:', err.message);
        setIsGeneratingAudio(false);
      }
    }

    playChunkBrowser(index, advanceNext);
  }, [
    geminiService,
    playChunkBrowser,
    speechChunks,
    speechSettings.engine,
    speechSettings.geminiVoice,
    speechSettings.rate,
    speechSettings.ttsQuality,
    stopActivePlayback,
  ]);

  const handleSpeak = useCallback(() => {
    if (audioElRef.current) {
      if (isSpeaking && !isPaused) {
        audioElRef.current.pause();
        setIsPaused(true);
      } else if (isPaused) {
        audioElRef.current.play();
        setIsPaused(false);
      } else {
        playChunk(chunkIndex);
      }
      return;
    }

    if (isSpeaking && !isPaused) {
      window.speechSynthesis.pause();
      setIsPaused(true);
    } else if (isPaused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
    } else {
      playChunk(chunkIndex);
    }
  }, [chunkIndex, isPaused, isSpeaking, playChunk]);

  const speakNext = useCallback(() => {
    if (chunkIndex < speechChunks.length - 1) {
      const nextIdx = chunkIndex + 1;
      setChunkIndex(nextIdx);
      setIsSpeaking(false);
      setTimeout(() => playChunk(nextIdx), 100);
    }
  }, [chunkIndex, playChunk, speechChunks]);

  const speakPrev = useCallback(() => {
    if (chunkIndex > 0) {
      const prevIdx = chunkIndex - 1;
      setChunkIndex(prevIdx);
      setIsSpeaking(false);
      setTimeout(() => playChunk(prevIdx), 100);
    }
  }, [chunkIndex, playChunk]);

  return {
    isGeneratingAudio,
    isSpeaking,
    isPaused,
    speechChunks,
    chunkIndex,
    speechSettings,
    setSpeechSettings,
    generateAudio,
    handleSpeak,
    speakNext,
    speakPrev,
    resetAudioState
  };
}
