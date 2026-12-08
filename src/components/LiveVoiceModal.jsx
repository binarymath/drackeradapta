import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
    Mic,
    MicOff,
    PhoneOff,
    VolumeX,
    Send,
    X,
    Minus,
    Maximize2,
    Sparkles,
    Trash2,
    Copy,
    Check,
    Loader2,
    Radio,
    Square,
} from 'lucide-react';
import { useGemini } from '../contexts/GeminiContext';
import { useActivity } from '../contexts/ActivityContext';
import { buildPlatformKnowledgePrompt } from '../core/prompts/platformKnowledge';
import { toast } from './ui/Toast';

const GEMINI_VOICES = [
    { value: 'Puck', label: 'Puck (Masculina Jovem / Infantil — Drácker)' },
    { value: 'Fenrir', label: 'Fenrir (Masculina Energética)' },
    { value: 'Charon', label: 'Charon (Masculina Calma)' },
    { value: 'Aoede', label: 'Aoede (Acolhedora)' },
    { value: 'Kore', label: 'Kore (Didática)' },
    { value: 'Zephyr', label: 'Zephyr (Suave)' },
];

export const LiveVoiceModal = ({ isOpen, onClose, onActiveChange }) => {
    const { geminiService, apiKey, selectedModel, setShowSettings } = useGemini();
    const { topic, lessonDetails, activeActivity, difficulty, tabs, classes, selectedClassId, officialSession } = useActivity();

    // --- CONVERSATION STATE ---
    // mode: 'live' (gemini-4-live WebSocket) | 'turn' (fallback: 3.5-transcribe + chat + 3.8-tts)
    const [mode, setMode] = useState('live');
    const [status, setStatus] = useState('idle'); // idle | connecting | live | listening | thinking | speaking
    const [isMuted, setIsMuted] = useState(false);
    const [voiceName, setVoiceName] = useState('Puck');
    const [audioLevel, setAudioLevel] = useState(0);
    const [isModelSpeaking, setIsModelSpeaking] = useState(false);

    // Histórico de perguntas e respostas
    const [qaItems, setQaItems] = useState([]);
    const [draftUserText, setDraftUserText] = useState('');
    const [draftModelText, setDraftModelText] = useState('');
    const [typedQuestion, setTypedQuestion] = useState('');
    const [copiedId, setCopiedId] = useState(null);

    // Layout / Minimizar
    const [isMinimized, setIsMinimized] = useState(false);

    // --- REFS ---
    const liveSessionRef = useRef(null);
    const draftUserRef = useRef('');
    const draftModelRef = useRef('');
    const feedEndRef = useRef(null);

    // Fallback Turn-by-Turn refs
    const mediaRecorderRef = useRef(null);
    const audioChunksRef = useRef([]);
    const fallbackAudioRef = useRef(null);
    const fallbackAudioUrlRef = useRef(null);
    const qaHistoryRef = useRef([]);

    useEffect(() => {
        qaHistoryRef.current = qaItems;
    }, [qaItems]);

    const isSessionLive = status === 'live' || status === 'connecting' || status === 'listening' || status === 'thinking' || status === 'speaking';

    useEffect(() => {
        if (onActiveChange) {
            onActiveChange(isSessionLive);
        }
    }, [isSessionLive, onActiveChange]);

    // Auto-scroll do feed de Perguntas e Respostas
    useEffect(() => {
        feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [qaItems.length, draftUserText, draftModelText]);

    const buildSystemInstruction = useCallback(() => {
        const contextParts = [];
        if (topic) contextParts.push(`Tema atual no sistema: "${topic}".`);
        if (difficulty) contextParts.push(`Nível/Faixa etária selecionada: "${difficulty}".`);
        if (activeActivity?.title) {
            contextParts.push(`Atividade aberta na tela: "${activeActivity.title}" (tipo: ${activeActivity.type || 'geral'}).`);
        }
        if (lessonDetails) {
            contextParts.push(`Detalhes da aula informados na conversa docente: "${String(lessonDetails).slice(0, 400)}".`);
        }

        const platformKnowledge = buildPlatformKnowledgePrompt({
            tabs,
            classes,
            selectedClassId,
            topic,
            difficulty,
            officialSession,
            enableActionButtons: false,
        });

        return `Você é o Drácker, o dragãozinho mascote e assistente pedagógico do sistema Drácker Adapta, respondendo ao vivo às perguntas docente ou da turma em Português do Brasil.
DIRETRIZES DE IDENTIDADE E VOZ (OBRIGATÓRIAS):
- Sempre se identifique e fale como o Drácker (nunca diga que é Gemini ou assistente genérico).
- Ao se dirigir a quem conversa com você, use sempre "docente" ou "você" — nunca use "professor" nem "professora", mantendo a fala padronizada para qualquer docente.
- Use uma voz masculina infantilizada, jovem, alegre, curiosa, acolhedora e expressiva (como um menino/dragãozinho entusiasmado em ajudar na aula).
- Responda de forma clara e natural para ser ouvida em voz alta (sem formatação Markdown, asteriscos ou LaTeX; fale frações e cálculos por extenso).
- Mantenha respostas concisas (2 a 5 frases) a menos que o usuário peça aprofundamento.
- Ajude com dúvidas pedagógicas, ideias rápidas para a aula, explicações didáticas e oriente passo a passo como usar qualquer ferramenta do Drácker Adapta.
${contextParts.length ? `\nCONTEXTO ATUAL DO SISTEMA:\n${contextParts.join('\n')}` : ''}

${platformKnowledge}`;
    }, [activeActivity?.title, activeActivity?.type, classes, difficulty, lessonDetails, officialSession, selectedClassId, tabs, topic]);

    const stopFallbackAudio = useCallback(() => {
        if (fallbackAudioRef.current) {
            try {
                fallbackAudioRef.current.pause();
                fallbackAudioRef.current.src = '';
            } catch {
                // noop
            }
            fallbackAudioRef.current = null;
        }
        if (fallbackAudioUrlRef.current) {
            URL.revokeObjectURL(fallbackAudioUrlRef.current);
            fallbackAudioUrlRef.current = null;
        }
        window.speechSynthesis?.cancel();
        setIsModelSpeaking(false);
    }, []);

    const stopAll = useCallback(() => {
        if (liveSessionRef.current) {
            liveSessionRef.current.disconnect();
            liveSessionRef.current = null;
        }
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            try {
                mediaRecorderRef.current.stop();
            } catch {
                // noop
            }
        }
        stopFallbackAudio();
        draftUserRef.current = '';
        draftModelRef.current = '';
        setDraftUserText('');
        setDraftModelText('');
        setAudioLevel(0);
        setIsMuted(false);
        setIsModelSpeaking(false);
        setStatus('idle');
    }, [stopFallbackAudio]);

    // Limpeza ao desmontar
    useEffect(() => {
        return () => {
            stopAll();
        };
    }, [stopAll]);

    const flushUserDraft = useCallback(() => {
        const text = draftUserRef.current.trim();
        if (!text) return;
        setQaItems((prev) => [
            ...prev,
            { id: `u-${Date.now()}-${Math.random()}`, role: 'user', text, timestamp: Date.now() },
        ]);
        draftUserRef.current = '';
        setDraftUserText('');
    }, []);

    const flushModelDraft = useCallback(() => {
        const text = draftModelRef.current.trim();
        if (!text) return;
        setQaItems((prev) => [
            ...prev,
            { id: `m-${Date.now()}-${Math.random()}`, role: 'model', text, timestamp: Date.now() },
        ]);
        draftModelRef.current = '';
        setDraftModelText('');
    }, []);

    // --- INICIAR SESSÃO AO VIVO (gemini-4-live) ---
    const startLiveConversation = async () => {
        if (!apiKey || !geminiService) {
            toast('Insira sua Chave de API Gemini nas configurações para iniciar a conversa ao vivo.');
            setShowSettings(true);
            return;
        }

        stopAll();
        setMode('live');
        setStatus('connecting');

        try {
            const session = geminiService.createLiveVoiceSession({
                voiceName,
                systemInstruction: buildSystemInstruction(),
                onStatus: (st) => {
                    if (st === 'live') setStatus('live');
                    else if (st === 'connecting' || st === 'setup') setStatus('connecting');
                },
                onAudioLevel: (lvl) => setAudioLevel(lvl),
                onSpeakingChange: (speaking) => setIsModelSpeaking(speaking),
                onInputTranscript: (chunk) => {
                    if (!chunk) return;
                    // Se o modelo ainda tinha rascunho pendente, finaliza antes da nova pergunta
                    if (draftModelRef.current.trim()) {
                        flushModelDraft();
                    }
                    draftUserRef.current = `${draftUserRef.current}${chunk}`;
                    setDraftUserText(draftUserRef.current.trim());
                },
                onTranscript: (chunk) => {
                    if (!chunk) return;
                    // Assim que o Gemini começa a responder, fixa a pergunta do usuário no histórico
                    if (draftUserRef.current.trim()) {
                        flushUserDraft();
                    }
                    draftModelRef.current = `${draftModelRef.current}${chunk}`;
                    setDraftModelText(draftModelRef.current.trim());
                },
                onTurnComplete: () => {
                    flushUserDraft();
                    flushModelDraft();
                },
                onInterrupted: () => {
                    flushModelDraft();
                },
                onError: (err) => {
                    console.warn('[LiveVoiceModal] Erro no Gemini 4 Live:', err);
                    toast(`Conexão ao vivo interrompida: ${err.message}`);
                },
                onClose: () => {
                    liveSessionRef.current = null;
                    setStatus((curr) => (curr === 'live' ? 'idle' : curr));
                    setIsModelSpeaking(false);
                    setAudioLevel(0);
                },
            });

            liveSessionRef.current = session;
            await session.connect({ startMicrophone: true });
            setStatus('live');
            toast('Conversa ao vivo conectada (Gemini 4 Live)! Pode fazer sua pergunta.');
        } catch (err) {
            console.warn('[LiveVoiceModal] Gemini 4 Live indisponível, ativando modo de voz turno-a-turno:', err.message);
            if (liveSessionRef.current) {
                liveSessionRef.current.disconnect();
                liveSessionRef.current = null;
            }
            setMode('turn');
            setStatus('idle');
            toast('Modo ao vivo WebSocket indisponível nesta chave — ativado Modo Pergunta & Resposta por Voz (Gemini Transcribe + TTS).');
        }
    };

    const handleToggleMute = () => {
        if (!liveSessionRef.current) return;
        const nextMuted = !isMuted;
        liveSessionRef.current.setMuted(nextMuted);
        setIsMuted(nextMuted);
    };

    const handleInterruptVoice = () => {
        if (liveSessionRef.current) {
            liveSessionRef.current.interruptPlayback();
        }
        stopFallbackAudio();
    };

    // --- FALLBACK TURNO-A-TURNO (gemini-3.5-transcribe -> chat -> gemini-3.8-flash-tts/lite-tts) ---
    const speakTextWithGemini = async (text) => {
        if (!text || !geminiService) return;
        stopFallbackAudio();
        try {
            setStatus('speaking');
            setIsModelSpeaking(true);
            const cleanText = geminiService.cleanTextForSpeech(text);
            const { url } = await geminiService.generateSpeechAudioUrl(cleanText, {
                voice: voiceName,
                quality: 'auto',
            });
            fallbackAudioUrlRef.current = url;
            const audio = new Audio(url);
            fallbackAudioRef.current = audio;
            audio.onended = () => {
                setIsModelSpeaking(false);
                setStatus('idle');
                if (fallbackAudioUrlRef.current === url) {
                    URL.revokeObjectURL(url);
                    fallbackAudioUrlRef.current = null;
                }
            };
            audio.onerror = () => {
                setIsModelSpeaking(false);
                setStatus('idle');
            };
            await audio.play();
        } catch (err) {
            console.warn('[LiveVoiceModal] TTS Gemini indisponível, usando voz do navegador:', err.message);
            try {
                const utt = new SpeechSynthesisUtterance(text);
                utt.lang = 'pt-BR';
                utt.onend = () => {
                    setIsModelSpeaking(false);
                    setStatus('idle');
                };
                window.speechSynthesis.speak(utt);
            } catch {
                setIsModelSpeaking(false);
                setStatus('idle');
            }
        }
    };

    const answerQuestionInTurnMode = async (questionText) => {
        const cleanQ = String(questionText || '').trim();
        if (!cleanQ || !geminiService) return;

        const userItem = { id: `u-${Date.now()}`, role: 'user', text: cleanQ, timestamp: Date.now() };
        const nextItems = [...qaHistoryRef.current, userItem];
        setQaItems(nextItems);
        setStatus('thinking');

        try {
            const history = nextItems.map((m) => ({
                role: m.role === 'user' ? 'user' : 'model',
                parts: [{ text: m.text }],
            }));

            const reply = await geminiService.generateChatReply(history, buildSystemInstruction(), {
                model: selectedModel,
                maxOutputTokens: 1200,
                temperature: 0.7,
            });

            const modelItem = { id: `m-${Date.now()}`, role: 'model', text: reply, timestamp: Date.now() };
            setQaItems((prev) => [...prev, modelItem]);
            await speakTextWithGemini(reply);
        } catch (err) {
            console.error('[LiveVoiceModal] Erro ao responder pergunta:', err);
            toast(`Erro ao responder: ${err.message}`);
            setStatus('idle');
        }
    };

    const startTurnRecording = async () => {
        if (!apiKey || !geminiService) {
            toast('Configure sua Chave de API Gemini primeiro.');
            setShowSettings(true);
            return;
        }
        stopFallbackAudio();
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const recorder = new MediaRecorder(stream);
            mediaRecorderRef.current = recorder;
            audioChunksRef.current = [];

            recorder.ondataavailable = (e) => {
                if (e.data.size > 0) audioChunksRef.current.push(e.data);
            };

            recorder.onstop = async () => {
                stream.getTracks().forEach((t) => t.stop());
                const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
                if (blob.size < 200) {
                    setStatus('idle');
                    return;
                }
                setStatus('thinking');
                try {
                    const { text } = await geminiService.transcribeAudio(blob);
                    if (!text) {
                        toast('Não consegui entender sua pergunta. Tente falar novamente.');
                        setStatus('idle');
                        return;
                    }
                    await answerQuestionInTurnMode(text);
                } catch (err) {
                    toast(`Erro ao transcrever pergunta: ${err.message}`);
                    setStatus('idle');
                }
            };

            recorder.start();
            setStatus('listening');
        } catch (err) {
            console.error('Erro ao acessar microfone:', err);
            toast('Erro ao acessar microfone. Verifique as permissões.');
            setStatus('idle');
        }
    };

    const stopTurnRecording = () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
        }
    };

    // --- ENVIO DE PERGUNTA DIGITADA (FUNCIONA TANTO NO AO VIVO QUANTO NO TURNO) ---
    const handleSendTypedQuestion = async (e) => {
        e?.preventDefault();
        const q = typedQuestion.trim();
        if (!q) return;
        setTypedQuestion('');

        if (liveSessionRef.current && status === 'live') {
            setQaItems((prev) => [
                ...prev,
                { id: `u-${Date.now()}`, role: 'user', text: q, timestamp: Date.now() },
            ]);
            liveSessionRef.current.sendText(q);
            return;
        }

        await answerQuestionInTurnMode(q);
    };

    const handleCopy = (text, id) => {
        navigator.clipboard.writeText(text);
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 1800);
    };

    if (!isOpen) return null;

    const statusBadge = {
        idle: { label: mode === 'live' ? 'Drácker Pronto (Voz ao Vivo)' : 'Modo Voz por Turno', color: 'bg-slate-100 text-slate-600' },
        connecting: { label: 'Conectando...', color: 'bg-amber-100 text-amber-800' },
        live: { label: isModelSpeaking ? 'Drácker respondendo...' : isMuted ? 'Microfone mudo' : 'Ao Vivo • Ouvindo', color: isModelSpeaking ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800' },
        listening: { label: 'Ouvindo pergunta...', color: 'bg-rose-100 text-rose-800' },
        thinking: { label: 'Drácker pensando...', color: 'bg-amber-100 text-amber-800' },
        speaking: { label: 'Drácker respondendo...', color: 'bg-indigo-100 text-indigo-800' },
    }[status] || { label: 'Pronto', color: 'bg-slate-100 text-slate-600' };

    return (
        <div className="fixed bottom-4 right-4 z-50 no-print">
            <div className={`bg-white rounded-3xl border-2 border-indigo-200/80 shadow-2xl overflow-hidden flex flex-col transition-all duration-200 ${isMinimized ? 'w-72' : 'w-[360px] sm:w-[400px] max-h-[82vh]'}`}>
                {/* Cabeçalho */}
                <div className="bg-gradient-to-r from-indigo-600 via-indigo-700 to-purple-700 text-white px-4 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0 relative">
                            <img src="/dracker_character.png" alt="Drácker" className="w-7 h-7 object-contain" />
                            {(status === 'live' || status === 'listening' || status === 'speaking') && (
                                <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-indigo-700 animate-pulse" />
                            )}
                        </div>
                        <div className="min-w-0">
                            <div className="text-xs font-black tracking-wide truncate flex items-center gap-1.5">
                                <span>Falar ao Vivo com o Drácker</span>
                            </div>
                            <span className={`inline-block mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${statusBadge.color}`}>
                                {statusBadge.label}
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={() => setIsMinimized((p) => !p)}
                            className="p-1.5 rounded-lg hover:bg-white/15 transition-colors cursor-pointer"
                            title={isMinimized ? 'Expandir' : 'Minimizar'}
                        >
                            {isMinimized ? <Maximize2 className="w-4 h-4" /> : <Minus className="w-4 h-4" />}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                stopAll();
                                onClose();
                            }}
                            className="p-1.5 rounded-lg hover:bg-rose-500/80 transition-colors cursor-pointer"
                            title="Encerrar e fechar"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {!isMinimized && (
                    <>
                        {/* Barra de Voz & Modo */}
                        <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-bold text-slate-500 shrink-0">Voz:</span>
                                <select
                                    value={voiceName}
                                    disabled={status === 'live' || status === 'connecting'}
                                    onChange={(e) => setVoiceName(e.target.value)}
                                    className="bg-white border border-slate-300 rounded-lg px-2 py-0.5 text-[11px] font-bold text-slate-800 disabled:opacity-60"
                                >
                                    {GEMINI_VOICES.map((v) => (
                                        <option key={v.value} value={v.value}>{v.label}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => {
                                        stopAll();
                                        setMode((m) => (m === 'live' ? 'turn' : 'live'));
                                    }}
                                    className="px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-[10px] cursor-pointer"
                                    title="Alternar entre Tempo Real contínuo (Gemini 4 Live) e Turno-a-Turno"
                                >
                                    {mode === 'live' ? 'Modo: Ao Vivo' : 'Modo: Turno'}
                                </button>
                                {qaItems.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setQaItems([])}
                                        className="p-1 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
                                        title="Limpar perguntas e respostas"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Área de Perguntas e Respostas */}
                        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 min-h-[220px] max-h-[340px] bg-gradient-to-b from-white to-slate-50/80 custom-scrollbar">
                            {qaItems.length === 0 && !draftUserText && !draftModelText ? (
                                <div className="h-full flex flex-col items-center justify-center text-center py-6 px-3 text-slate-500">
                                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center mb-2.5 text-indigo-600">
                                        <Sparkles className="w-6 h-6" />
                                    </div>
                                    <p className="text-xs font-extrabold text-slate-700">
                                        Faça uma pergunta por voz ao Gemini
                                    </p>
                                    <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                                        Clique no microfone abaixo para conversar ao vivo com resposta em áudio e texto em tempo real.
                                    </p>
                                    {topic && (
                                        <span className="mt-2.5 text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-1 rounded-full">
                                            Contexto ativo: {topic}
                                        </span>
                                    )}
                                </div>
                            ) : (
                                <>
                                    {qaItems.map((item) => {
                                        const isUser = item.role === 'user';
                                        return (
                                            <div key={item.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                                                <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 mb-0.5 px-1">
                                                    {isUser ? 'Sua Pergunta' : 'Drácker'}
                                                </span>
                                                <div
                                                    className={`relative max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs ${
                                                        isUser
                                                            ? 'bg-indigo-600 text-white rounded-tr-sm'
                                                            : 'bg-white border border-slate-200 text-slate-800 rounded-tl-sm pr-8'
                                                    }`}
                                                >
                                                    <p className="whitespace-pre-wrap">{item.text}</p>
                                                    {!isUser && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleCopy(item.text, item.id)}
                                                            className="absolute top-2 right-2 p-1 text-slate-400 hover:text-indigo-600 rounded cursor-pointer"
                                                            title="Copiar resposta"
                                                        >
                                                            {copiedId === item.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}

                                    {/* Rascunho ao vivo da pergunta do usuário */}
                                    {draftUserText && (
                                        <div className="flex flex-col items-end">
                                            <span className="text-[9px] font-black uppercase tracking-wider text-indigo-400 mb-0.5 px-1">
                                                Ouvindo você...
                                            </span>
                                            <div className="max-w-[90%] rounded-2xl rounded-tr-sm px-3.5 py-2 text-xs bg-indigo-500/80 text-white italic">
                                                {draftUserText}
                                            </div>
                                        </div>
                                    )}

                                    {/* Rascunho ao vivo da resposta do Gemini */}
                                    {draftModelText && (
                                        <div className="flex flex-col items-start">
                                            <span className="text-[9px] font-black uppercase tracking-wider text-emerald-600 mb-0.5 px-1">
                                                Drácker falando...
                                            </span>
                                            <div className="max-w-[90%] rounded-2xl rounded-tl-sm px-3.5 py-2 text-xs bg-white border border-indigo-200 text-slate-800">
                                                {draftModelText}
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}
                            <div ref={feedEndRef} />
                        </div>

                        {/* Painel de Controles de Voz */}
                        <div className="p-3.5 bg-white border-t border-slate-200 space-y-3">
                            {/* Indicador visual de áudio ao vivo */}
                            {(status === 'live' || status === 'listening' || isModelSpeaking) && (
                                <div className="flex items-center justify-center gap-1.5 h-6">
                                    {[0.4, 0.75, 1, 0.85, 0.55, 0.9, 0.45].map((weight, i) => {
                                        const activeAmp = isModelSpeaking
                                            ? 0.55 + ((i % 3) * 0.18)
                                            : status === 'listening'
                                                ? 0.65
                                                : Math.max(0.15, audioLevel * weight);
                                        return (
                                            <span
                                                key={i}
                                                className={`w-1.5 rounded-full transition-all duration-100 ${
                                                    isModelSpeaking ? 'bg-indigo-500 animate-pulse' : 'bg-emerald-500'
                                                }`}
                                                style={{ height: `${Math.round(Math.min(24, Math.max(5, activeAmp * 24)))}px` }}
                                            />
                                        );
                                    })}
                                </div>
                            )}

                            {/* Botões Principais */}
                            <div className="flex items-center justify-center gap-3">
                                {mode === 'live' ? (
                                    status === 'live' ? (
                                        <>
                                            <button
                                                type="button"
                                                onClick={handleToggleMute}
                                                className={`w-11 h-11 rounded-full flex items-center justify-center border transition-all cursor-pointer ${
                                                    isMuted
                                                        ? 'bg-amber-100 border-amber-300 text-amber-800'
                                                        : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                                                }`}
                                                title={isMuted ? 'Ativar microfone' : 'Mutar microfone'}
                                            >
                                                {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                                            </button>

                                            <button
                                                type="button"
                                                onClick={stopAll}
                                                className="px-5 h-11 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center gap-2 shadow-lg shadow-rose-500/25 cursor-pointer active:scale-95 transition-all"
                                            >
                                                <PhoneOff className="w-4 h-4" />
                                                <span>Encerrar Conversa</span>
                                            </button>

                                            {isModelSpeaking && (
                                                <button
                                                    type="button"
                                                    onClick={handleInterruptVoice}
                                                    className="w-11 h-11 rounded-full bg-indigo-100 hover:bg-indigo-200 border border-indigo-300 text-indigo-800 flex items-center justify-center cursor-pointer"
                                                    title="Silenciar resposta atual"
                                                >
                                                    <VolumeX className="w-5 h-5" />
                                                </button>
                                            )}
                                        </>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={startLiveConversation}
                                            disabled={status === 'connecting'}
                                            className="w-full h-11 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 disabled:opacity-60 text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/25 cursor-pointer active:scale-[0.99] transition-all"
                                        >
                                            {status === 'connecting' ? (
                                                <>
                                                    <Loader2 className="w-4 h-4 animate-spin" />
                                                    <span>Conectando ao Gemini 4 Live...</span>
                                                </>
                                            ) : (
                                                <>
                                                    <Radio className="w-4 h-4" />
                                                    <span>Iniciar Conversa de Voz ao Vivo</span>
                                                </>
                                            )}
                                        </button>
                                    )
                                ) : (
                                    /* Modo Turno-a-Turno (Falar Pergunta -> Ouvir Resposta) */
                                    <div className="flex items-center justify-center gap-2 w-full">
                                        {status === 'listening' ? (
                                            <button
                                                type="button"
                                                onClick={stopTurnRecording}
                                                className="flex-1 h-11 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center justify-center gap-2 shadow-md animate-pulse cursor-pointer"
                                            >
                                                <Square className="w-4 h-4 fill-current" />
                                                <span>Parar e Enviar Pergunta</span>
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={startTurnRecording}
                                                disabled={status === 'thinking'}
                                                className="flex-1 h-11 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 disabled:opacity-50 text-white font-black text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer"
                                            >
                                                {status === 'thinking' ? (
                                                    <>
                                                        <Loader2 className="w-4 h-4 animate-spin" />
                                                        <span>Processando resposta...</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <Mic className="w-4 h-4" />
                                                        <span>Fazer Pergunta por Voz</span>
                                                    </>
                                                )}
                                            </button>
                                        )}
                                        {isModelSpeaking && (
                                            <button
                                                type="button"
                                                onClick={handleInterruptVoice}
                                                className="w-11 h-11 rounded-2xl bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 flex items-center justify-center cursor-pointer"
                                                title="Parar áudio"
                                            >
                                                <VolumeX className="w-4 h-4" />
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Campo rápido para digitar pergunta e receber resposta em voz */}
                            <form onSubmit={handleSendTypedQuestion} className="flex items-center gap-1.5">
                                <input
                                    type="text"
                                    value={typedQuestion}
                                    onChange={(e) => setTypedQuestion(e.target.value)}
                                    placeholder="Ou digite uma pergunta para o Gemini responder..."
                                    disabled={!apiKey || status === 'thinking'}
                                    className="flex-1 text-xs px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400"
                                />
                                <button
                                    type="submit"
                                    disabled={!typedQuestion.trim() || !apiKey || status === 'thinking'}
                                    className="p-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white transition-colors cursor-pointer"
                                    title="Enviar pergunta"
                                >
                                    <Send className="w-3.5 h-3.5" />
                                </button>
                            </form>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

export default LiveVoiceModal;
