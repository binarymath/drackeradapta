import React, { useState, useEffect, useRef } from 'react';
import {
    Mic,
    Square,
    Play,
    Pause,
    Download,
    X,
    Minus,
    Maximize2,
    RotateCcw,
    FileText,
    Radio,
    Languages,
    Copy,
    Check,
    Loader2,
} from 'lucide-react';

import { Button } from './ui/Button';
import { formatClock } from '../utils/time';
import { toast } from './ui/Toast';
import { useGemini } from '../contexts/GeminiContext';

const TRANSLATE_LANGUAGES = [
    { code: 'en', label: 'Inglês (EN)' },
    { code: 'es', label: 'Espanhol (ES)' },
    { code: 'pt-BR', label: 'Português (PT-BR)' },
    { code: 'fr', label: 'Francês (FR)' },
];

// Using a fixed position discrete widget approach
export const AudioRecorderModal = ({ isOpen, onClose }) => {
    const { geminiService, apiKey } = useGemini();

    // --- MODE: 'record' (gemini-3.5-transcribe) | 'live_transcribe' (gemini-3.5-transcribe-live) | 'live_translate' (gemini-4-live-translate) ---
    const [activeMode, setActiveMode] = useState('record');
    const [targetLang, setTargetLang] = useState('en');

    // --- RECORDING STATE ---
    const [isRecording, setIsRecording] = useState(false);
    const [isPaused, setIsPaused] = useState(false); // For playback
    const [duration, setDuration] = useState(0);
    const [audioBlob, setAudioBlob] = useState(null);
    const [audioUrl, setAudioUrl] = useState(null);
    const [isMinimized, setIsMinimized] = useState(false);

    // --- AI TRANSCRIPTION / LIVE STATE ---
    const [transcript, setTranscript] = useState('');
    const [isTranscribing, setIsTranscribing] = useState(false);
    const [isLiveActive, setIsLiveActive] = useState(false);
    const [liveStatus, setLiveStatus] = useState('idle');
    const [copiedTranscript, setCopiedTranscript] = useState(false);

    // Dragging State
    const [position, setPosition] = useState({ x: window.innerWidth - 340, y: window.innerHeight - 260 });
    const [isDragging, setIsDragging] = useState(false);
    const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

    // --- REFS ---
    const mediaRecorderRef = useRef(null);
    const audioChunksRef = useRef([]);
    const canvasRef = useRef(null);
    const animationRef = useRef(null);
    const audioContextRef = useRef(null);
    const analyserRef = useRef(null);
    const sourceRef = useRef(null);
    const timerIntervalRef = useRef(null);
    const audioPlayerRef = useRef(null);
    const liveSessionRef = useRef(null);

    // --- EFFECTS ---
    useEffect(() => {
        if (isOpen) {
            if (position.x > window.innerWidth || position.y > window.innerHeight) {
                setPosition({ x: Math.max(16, window.innerWidth - 340), y: Math.max(16, window.innerHeight - 340) });
            }

            if (!isRecording && !audioBlob && !isLiveActive) {
                setDuration(0);
            }
        } else {
            stopRecordingContext();
            stopLiveSession();
        }
        return () => {
            stopRecordingContext();
            stopLiveSession();
        };
    }, [isOpen]);

    // Timer Logic
    useEffect(() => {
        if (isRecording || isLiveActive) {
            timerIntervalRef.current = setInterval(() => {
                setDuration(prev => prev + 1);
            }, 1000);
        } else {
            clearInterval(timerIntervalRef.current);
        }
        return () => clearInterval(timerIntervalRef.current);
    }, [isRecording, isLiveActive]);

    // Dragging Logic
    useEffect(() => {
        const handleMouseMove = (e) => {
            if (isDragging) {
                e.preventDefault();
                setPosition({
                    x: e.clientX - dragOffset.x,
                    y: e.clientY - dragOffset.y
                });
            }
        };

        const handleMouseUp = () => setIsDragging(false);

        const handleTouchMove = (e) => {
            if (isDragging) {
                const touch = e.touches[0];
                setPosition({
                    x: touch.clientX - dragOffset.x,
                    y: touch.clientY - dragOffset.y
                });
            }
        };

        const handleTouchEnd = () => setIsDragging(false);

        if (isDragging) {
            window.addEventListener('mousemove', handleMouseMove);
            window.addEventListener('mouseup', handleMouseUp);
            window.addEventListener('touchmove', handleTouchMove, { passive: false });
            window.addEventListener('touchend', handleTouchEnd);
        }

        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
            window.removeEventListener('touchmove', handleTouchMove);
            window.removeEventListener('touchend', handleTouchEnd);
        };
    }, [isDragging, dragOffset]);

    const handleMouseDown = (e) => {
        setIsDragging(true);
        setDragOffset({ x: e.clientX - position.x, y: e.clientY - position.y });
    };

    const handleTouchStart = (e) => {
        setIsDragging(true);
        const touch = e.touches[0];
        setDragOffset({ x: touch.clientX - position.x, y: touch.clientY - position.y });
    };

    // --- RECORDING FUNCTIONS ---
    const startRecording = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

            mediaRecorderRef.current = new MediaRecorder(stream);
            audioChunksRef.current = [];

            mediaRecorderRef.current.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    audioChunksRef.current.push(event.data);
                }
            };

            mediaRecorderRef.current.onstop = () => {
                const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
                const url = URL.createObjectURL(blob);
                setAudioBlob(blob);
                setAudioUrl(url);
                stream.getTracks().forEach(track => track.stop());
                stopVisualizer();
            };

            mediaRecorderRef.current.start();
            setIsRecording(true);
            setAudioBlob(null);
            setAudioUrl(null);
            setTranscript('');
            setDuration(0);

            initVisualizer(stream);

        } catch (err) {
            console.error("Error accessing microphone:", err);
            toast("Erro ao acessar microfone. Verifique as permissões.");
        }
    };

    const stopRecording = () => {
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stop();
            setIsRecording(false);
            clearInterval(timerIntervalRef.current);
        }
    };

    const stopRecordingContext = () => {
        stopRecording();
        if (audioUrl) {
            URL.revokeObjectURL(audioUrl);
        }
        stopVisualizer();
    };

    // --- AI BATCH TRANSCRIPTION (gemini-3.5-transcribe) ---
    const handleTranscribeRecording = async () => {
        if (!audioBlob) return;
        if (!geminiService || !apiKey) {
            toast('Configure sua Chave de API Gemini nas configurações para transcrever.');
            return;
        }

        setIsTranscribing(true);
        try {
            const { text } = await geminiService.transcribeAudio(audioBlob);
            setTranscript(text);
            toast('Áudio transcrito com Gemini 3.5 Transcribe!');
        } catch (err) {
            console.error('Erro ao transcrever áudio:', err);
            toast(`Falha na transcrição: ${err.message}`);
        } finally {
            setIsTranscribing(false);
        }
    };

    // --- AI LIVE SESSION (gemini-3.5-transcribe-live / gemini-4-live-translate) ---
    const stopLiveSession = () => {
        if (liveSessionRef.current) {
            liveSessionRef.current.disconnect();
            liveSessionRef.current = null;
        }
        setIsLiveActive(false);
        setLiveStatus('idle');
    };

    const startLiveSession = async () => {
        if (!geminiService || !apiKey) {
            toast('Configure sua Chave de API Gemini nas configurações para usar o modo ao vivo.');
            return;
        }

        stopLiveSession();
        setTranscript('');
        setDuration(0);
        setLiveStatus('connecting');

        try {
            const isTranslate = activeMode === 'live_translate';
            const session = isTranslate
                ? geminiService.createLiveTranslateSession({
                    targetLanguageCode: targetLang,
                    onStatus: (st) => setLiveStatus(st),
                    onTranscript: (chunk) => setTranscript((prev) => `${prev}${prev ? ' ' : ''}${chunk}`.trim()),
                    onInputTranscript: (chunk) => setTranscript((prev) => `${prev}${prev ? '\n' : ''}[Original] ${chunk}`.trim()),
                    onError: (err) => {
                        toast(`Erro no tradutor ao vivo: ${err.message}`);
                        stopLiveSession();
                    },
                    onClose: () => {
                        setIsLiveActive(false);
                        setLiveStatus('idle');
                    },
                })
                : geminiService.createLiveTranscriptionSession({
                    onStatus: (st) => setLiveStatus(st),
                    onTranscript: (chunk) => setTranscript((prev) => `${prev}${prev ? ' ' : ''}${chunk}`.trim()),
                    onInputTranscript: (chunk) => setTranscript((prev) => `${prev}${prev ? ' ' : ''}${chunk}`.trim()),
                    onError: (err) => {
                        toast(`Erro na transcrição ao vivo: ${err.message}`);
                        stopLiveSession();
                    },
                    onClose: () => {
                        setIsLiveActive(false);
                        setLiveStatus('idle');
                    },
                });

            liveSessionRef.current = session;
            await session.connect({ startMicrophone: true });
            setIsLiveActive(true);
            toast(
                isTranslate
                    ? `Tradução ao vivo ativa (${targetLang}) com Gemini 4 Live Translate`
                    : 'Transcrição ao vivo ativa com Gemini 3.5 Transcribe Live'
            );
        } catch (err) {
            console.error('Erro ao iniciar sessão Live:', err);
            toast(`Não foi possível iniciar o modo ao vivo: ${err.message}`);
            stopLiveSession();
        }
    };

    const handleModeSwitch = (nextMode) => {
        if (isRecording) stopRecording();
        if (isLiveActive) stopLiveSession();
        setActiveMode(nextMode);
    };

    const handleCopyTranscript = () => {
        if (!transcript) return;
        navigator.clipboard.writeText(transcript);
        setCopiedTranscript(true);
        setTimeout(() => setCopiedTranscript(false), 1800);
    };

    // --- AUDIO PLAYER ---
    const togglePlayback = () => {
        if (!audioPlayerRef.current) return;
        if (audioPlayerRef.current.paused) {
            audioPlayerRef.current.play();
            setIsPaused(false);
        } else {
            audioPlayerRef.current.pause();
            setIsPaused(true);
        }
    };

    // --- VISUALIZER ---
    const initVisualizer = (stream) => {
        if (!audioContextRef.current) {
            audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
        }

        analyserRef.current = audioContextRef.current.createAnalyser();
        sourceRef.current = audioContextRef.current.createMediaStreamSource(stream);
        sourceRef.current.connect(analyserRef.current);

        analyserRef.current.fftSize = 256;
        drawVisualizer();
    };

    const drawVisualizer = () => {
        if (!canvasRef.current || !analyserRef.current) return;

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        const bufferLength = analyserRef.current.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        const draw = () => {
            animationRef.current = requestAnimationFrame(draw);
            analyserRef.current.getByteFrequencyData(dataArray);

            ctx.clearRect(0, 0, canvas.width, canvas.height);

            const barWidth = (canvas.width / bufferLength) * 2.5;
            let barHeight;
            let x = 0;

            for (let i = 0; i < bufferLength; i++) {
                barHeight = dataArray[i] / 2;

                const gradient = ctx.createLinearGradient(0, canvas.height - barHeight, 0, canvas.height);
                gradient.addColorStop(0, '#d97706');
                gradient.addColorStop(1, '#78350f');

                ctx.fillStyle = gradient;
                ctx.fillRect(x, canvas.height - barHeight, barWidth, barHeight);

                x += barWidth + 1;
            }
        };
        draw();
    };

    const stopVisualizer = () => {
        if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };

    // --- RENDER ---
    if (!isOpen) return null;

    const isBusy = isRecording || isLiveActive;

    return (
        <div
            className={`fixed z-50 transition-shadow duration-300 drop-shadow-2xl ${isMinimized ? 'w-auto' : 'w-80'}`}
            style={{
                left: position.x,
                top: position.y,
                cursor: isDragging ? 'grabbing' : 'default'
            }}
        >
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-lg flex flex-col">

                {/* Header / Drag Handle */}
                <div
                    onMouseDown={handleMouseDown}
                    onTouchStart={handleTouchStart}
                    className={`flex items-center justify-between bg-brown-50 p-2 border-b border-brown-100 cursor-grab active:cursor-grabbing select-none ${isBusy ? 'animate-pulse-slow bg-red-50' : ''}`}
                >
                    <div className="flex items-center gap-2 pointer-events-none">
                        <div className={`w-2 h-2 rounded-full ${isBusy ? 'bg-red-500 animate-pulse' : 'bg-brown-400'}`}></div>
                        <span className="text-xs font-bold text-brown-800 uppercase tracking-wide">
                            {isRecording
                                ? 'Gravando...'
                                : isLiveActive
                                    ? activeMode === 'live_translate'
                                        ? 'Traduzindo ao Vivo'
                                        : 'Transcrevendo ao Vivo'
                                    : 'Estúdio de Áudio IA'}
                        </span>
                    </div>
                    <div className="flex gap-1">
                        <button onClick={() => setIsMinimized(!isMinimized)} className="p-1 hover:bg-brown-200 rounded text-brown-600">
                            {isMinimized ? <Maximize2 className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                        </button>
                        <button onClick={onClose} className="p-1 hover:bg-red-100 rounded text-brown-600 hover:text-red-500">
                            <X className="w-3 h-3" />
                        </button>
                    </div>
                </div>

                {/* Content Area */}
                {!isMinimized && (
                    <div className="p-3 bg-white flex flex-col gap-3">

                        {/* Seletor de Modo Inteligente */}
                        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-brown-50 border border-brown-100 text-[10px] font-bold">
                            <button
                                type="button"
                                onClick={() => handleModeSwitch('record')}
                                className={`py-1 px-1.5 rounded-lg flex items-center justify-center gap-1 transition-all ${
                                    activeMode === 'record'
                                        ? 'bg-white text-brown-900 shadow-xs'
                                        : 'text-brown-600 hover:text-brown-900'
                                }`}
                                title="Gravar e transcrever com gemini-3.5-transcribe"
                            >
                                <Mic className="w-3 h-3" />
                                Gravar
                            </button>
                            <button
                                type="button"
                                onClick={() => handleModeSwitch('live_transcribe')}
                                className={`py-1 px-1.5 rounded-lg flex items-center justify-center gap-1 transition-all ${
                                    activeMode === 'live_transcribe'
                                        ? 'bg-white text-indigo-800 shadow-xs'
                                        : 'text-brown-600 hover:text-brown-900'
                                }`}
                                title="Transcrição ao vivo com gemini-3.5-transcribe-live"
                            >
                                <Radio className="w-3 h-3" />
                                Ao Vivo
                            </button>
                            <button
                                type="button"
                                onClick={() => handleModeSwitch('live_translate')}
                                className={`py-1 px-1.5 rounded-lg flex items-center justify-center gap-1 transition-all ${
                                    activeMode === 'live_translate'
                                        ? 'bg-white text-emerald-800 shadow-xs'
                                        : 'text-brown-600 hover:text-brown-900'
                                }`}
                                title="Tradução simultânea com gemini-4-live-translate"
                            >
                                <Languages className="w-3 h-3" />
                                Traduzir
                            </button>
                        </div>

                        {activeMode === 'live_translate' && (
                            <div className="flex items-center justify-between gap-2 text-[11px] bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-lg">
                                <span className="font-bold text-emerald-900">Idioma alvo:</span>
                                <select
                                    value={targetLang}
                                    disabled={isLiveActive}
                                    onChange={(e) => setTargetLang(e.target.value)}
                                    className="bg-white border border-emerald-300 rounded px-2 py-0.5 text-[11px] font-semibold text-emerald-950"
                                >
                                    {TRANSLATE_LANGUAGES.map((l) => (
                                        <option key={l.code} value={l.code}>{l.label}</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {/* Visualizer / Timer Display */}
                        <div className="relative h-20 bg-brown-50 rounded-lg border border-brown-100 overflow-hidden flex items-center justify-center">
                            {isRecording ? (
                                <canvas ref={canvasRef} width={280} height={80} className="absolute inset-0 w-full h-full z-10" />
                            ) : isLiveActive ? (
                                <div className="text-center z-20 px-4">
                                    <div className="flex items-center justify-center gap-1.5 mb-1">
                                        <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                                        <span className="text-[11px] font-bold text-brown-800">
                                            {activeMode === 'live_translate'
                                                ? 'Gemini 4 Live Translate ativo'
                                                : 'Gemini 3.5 Transcribe Live ativo'}
                                        </span>
                                    </div>
                                    <span className="text-[10px] text-brown-500">Fale normalmente perto do microfone</span>
                                </div>
                            ) : audioUrl && activeMode === 'record' ? (
                                <div className="text-center z-20 w-full px-4">
                                    <audio ref={audioPlayerRef} src={audioUrl} onEnded={() => setIsPaused(true)} className="hidden" />
                                    <div className="flex items-center justify-center gap-2 mb-1">
                                        <div className="h-6 w-1 bg-brown-300 rounded-full animate-bounce" style={{ animationDelay: '0s' }}></div>
                                        <div className="h-10 w-1 bg-brown-400 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></div>
                                        <div className="h-6 w-1 bg-brown-300 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                                    </div>
                                    <span className="text-[10px] text-brown-500 block">Áudio pronto</span>
                                </div>
                            ) : (
                                <div className="text-brown-400 text-[10px] text-center px-3">
                                    {activeMode === 'record'
                                        ? 'Pressione para gravar (transcrição disponível após gravar)'
                                        : activeMode === 'live_transcribe'
                                            ? 'Pressione para iniciar transcrição em tempo real'
                                            : 'Pressione para tradução simultânea por voz'}
                                </div>
                            )}

                            {/* Timer Overlay */}
                            <div className="absolute bottom-1 right-2 z-30">
                                <span className="font-mono text-lg font-bold text-brown-800 tabular-nums drop-shadow-sm">
                                    {formatClock(duration)}
                                </span>
                            </div>
                        </div>

                        {/* Controls */}
                        <div className="flex items-center justify-center gap-3">
                            {activeMode === 'record' ? (
                                !audioUrl ? (
                                    isRecording ? (
                                        <Button onClick={stopRecording} className="w-10 h-10 rounded-full bg-red-500 hover:bg-red-600 shadow-lg text-white p-0 flex items-center justify-center">
                                            <Square className="w-4 h-4 fill-current" />
                                        </Button>
                                    ) : (
                                        <Button onClick={startRecording} className="w-10 h-10 rounded-full bg-brown-600 hover:bg-brown-700 shadow-lg text-white p-0 flex items-center justify-center group">
                                            <Mic className="w-5 h-5 group-hover:scale-110 transition-transform" />
                                        </Button>
                                    )
                                ) : (
                                    <>
                                        <Button onClick={() => { setAudioUrl(null); setAudioBlob(null); setTranscript(''); setDuration(0); }} variant="ghost" className="text-gray-400 hover:text-brown-600 p-1" title="Nova Gravação">
                                            <RotateCcw className="w-4 h-4" />
                                        </Button>

                                        <Button onClick={togglePlayback} className="w-10 h-10 rounded-full bg-brown-600 hover:bg-brown-700 text-white p-0 flex items-center justify-center">
                                            {isPaused || (audioPlayerRef.current?.paused) ? <Play className="w-4 h-4 ml-0.5" /> : <Pause className="w-4 h-4" />}
                                        </Button>

                                        <button
                                            type="button"
                                            onClick={handleTranscribeRecording}
                                            disabled={isTranscribing}
                                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                                            title="Transcrever áudio com gemini-3.5-transcribe"
                                        >
                                            {isTranscribing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                                            <span>{isTranscribing ? '...' : 'Transcrever'}</span>
                                        </button>

                                        <a href={audioUrl} download={`gravacao-${new Date().toLocaleTimeString().replace(/:/g, '-')}.webm`} className="btn-icon text-green-600 hover:bg-green-50 p-1" title="Baixar">
                                            <Download className="w-4 h-4" />
                                        </a>
                                    </>
                                )
                            ) : (
                                isLiveActive ? (
                                    <Button onClick={stopLiveSession} className="w-10 h-10 rounded-full bg-red-500 hover:bg-red-600 shadow-lg text-white p-0 flex items-center justify-center" title="Encerrar sessão ao vivo">
                                        <Square className="w-4 h-4 fill-current" />
                                    </Button>
                                ) : (
                                    <Button
                                        onClick={startLiveSession}
                                        disabled={liveStatus === 'connecting'}
                                        className={`w-10 h-10 rounded-full shadow-lg text-white p-0 flex items-center justify-center ${
                                            activeMode === 'live_translate'
                                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                                : 'bg-indigo-600 hover:bg-indigo-700'
                                        }`}
                                        title="Iniciar sessão ao vivo"
                                    >
                                        {liveStatus === 'connecting' ? (
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                        ) : activeMode === 'live_translate' ? (
                                            <Languages className="w-5 h-5" />
                                        ) : (
                                            <Radio className="w-5 h-5" />
                                        )}
                                    </Button>
                                )
                            )}
                        </div>

                        {/* Área de Transcrição */}
                        {transcript && (
                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs text-slate-800 space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-black uppercase text-indigo-700">Transcrição IA</span>
                                    <button
                                        type="button"
                                        onClick={handleCopyTranscript}
                                        className="text-[10px] font-bold text-slate-500 hover:text-indigo-700 flex items-center gap-1"
                                    >
                                        {copiedTranscript ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                                        {copiedTranscript ? 'Copiado' : 'Copiar'}
                                    </button>
                                </div>
                                <p className="max-h-28 overflow-y-auto whitespace-pre-wrap leading-relaxed custom-scrollbar">
                                    {transcript}
                                </p>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};
