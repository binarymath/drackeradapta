import React, { useEffect, useState } from 'react';
import { Play, Save, RefreshCw, Volume2, Sparkles } from 'lucide-react';

// UI Components
import { Modal } from './ui/Modal';
import { Button } from './ui/Button';
import { useGemini } from '../contexts/GeminiContext';

const GEMINI_VOICES = [
    { value: 'Aoede', label: 'Aoede (Expressiva e acolhedora)' },
    { value: 'Kore', label: 'Kore (Clara e didática)' },
    { value: 'Puck', label: 'Puck (Animada e lúdica)' },
    { value: 'Charon', label: 'Charon (Grave e pausada)' },
    { value: 'Fenrir', label: 'Fenrir (Firme e energética)' },
    { value: 'Zephyr', label: 'Zephyr (Suave e fluida)' },
];

export const VoiceSettingsModal = ({ isOpen, onClose, currentSettings, onSave }) => {
    const { geminiService, apiKey } = useGemini();
    const [voices, setVoices] = useState([]);
    const [engine, setEngine] = useState(currentSettings.engine || 'gemini_auto');
    const [geminiVoice, setGeminiVoice] = useState(currentSettings.geminiVoice || 'Puck');
    const [ttsQuality, setTtsQuality] = useState(currentSettings.ttsQuality || 'auto');
    const [selectedVoiceURI, setSelectedVoiceURI] = useState(currentSettings.voiceURI || '');
    const [rate, setRate] = useState(currentSettings.rate || 1.1);
    const [pitch, setPitch] = useState(currentSettings.pitch || 1.0);
    const [isTesting, setIsTesting] = useState(false);

    useEffect(() => {
        const loadVoices = () => {
            const allVoices = window.speechSynthesis.getVoices();

            // Sort voices: PT-BR first, then other PT, then alphabetical
            allVoices.sort((a, b) => {
                const aIsPTBR = a.lang === 'pt-BR';
                const bIsPTBR = b.lang === 'pt-BR';
                if (aIsPTBR && !bIsPTBR) return -1;
                if (!aIsPTBR && bIsPTBR) return 1;

                const aIsPT = a.lang.includes('pt');
                const bIsPT = b.lang.includes('pt');
                if (aIsPT && !bIsPT) return -1;
                if (!aIsPT && bIsPT) return 1;

                return a.name.localeCompare(b.name);
            });

            setVoices(allVoices);

            if (!selectedVoiceURI && allVoices.length > 0) {
                const defaultVoice = allVoices.find(v =>
                    v.lang.includes('pt') && (v.name.includes('Google') || v.name.includes('Microsoft'))
                ) || allVoices.find(v => v.lang.includes('pt')) || allVoices[0];

                if (defaultVoice) {
                    setSelectedVoiceURI(defaultVoice.voiceURI);
                }
            }
        };

        loadVoices();

        if (window.speechSynthesis.getVoices().length === 0) {
            setTimeout(loadVoices, 500);
            setTimeout(loadVoices, 2000);
        }

        window.speechSynthesis.onvoiceschanged = loadVoices;
        return () => { window.speechSynthesis.onvoiceschanged = null; };
    }, [selectedVoiceURI]);

    useEffect(() => {
        if (isOpen) {
            setEngine(currentSettings.engine || 'gemini_auto');
            setGeminiVoice(currentSettings.geminiVoice || 'Aoede');
            setTtsQuality(currentSettings.ttsQuality || 'auto');
            setSelectedVoiceURI(currentSettings.voiceURI || '');
            setRate(currentSettings.rate || 1.1);
            setPitch(currentSettings.pitch || 1.0);
        }
    }, [isOpen, currentSettings]);

    const handleTest = async () => {
        window.speechSynthesis.cancel();
        const sample = 'Olá! Esta é a voz inteligente do Drácker pronta para narrar suas aulas.';

        if (engine === 'gemini_auto' && geminiService && apiKey) {
            try {
                setIsTesting(true);
                const { url } = await geminiService.generateSpeechAudioUrl(sample, {
                    voice: geminiVoice,
                    quality: ttsQuality,
                });
                const audio = new Audio(url);
                audio.playbackRate = Math.min(2, Math.max(0.5, Number(rate) || 1));
                audio.onended = () => URL.revokeObjectURL(url);
                await audio.play();
                setIsTesting(false);
                return;
            } catch (e) {
                console.warn('Falha no teste Gemini TTS, usando navegador:', e);
                setIsTesting(false);
            }
        }

        const utterance = new SpeechSynthesisUtterance(sample);
        utterance.lang = 'pt-BR';
        const voice = window.speechSynthesis.getVoices().find(v => v.voiceURI === selectedVoiceURI);
        if (voice) utterance.voice = voice;
        utterance.rate = rate;
        utterance.pitch = pitch;
        window.speechSynthesis.speak(utterance);
    };

    const handleSaveLocal = () => {
        onSave({
            engine,
            geminiVoice,
            ttsQuality,
            voiceURI: selectedVoiceURI,
            rate,
            pitch,
        });
        onClose();
    };

    const footer = (
        <div className="flex gap-3 w-full">
            <Button
                onClick={handleTest}
                disabled={isTesting}
                variant="outline"
                className="flex-1"
                icon={Play}
            >
                {isTesting ? 'Gerando...' : 'Testar'}
            </Button>
            <Button
                onClick={handleSaveLocal}
                className="flex-1"
                icon={Save}
            >
                Salvar
            </Button>
        </div>
    );

    if (!isOpen) return null;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Configurar Narrador"
            icon={Volume2}
            size="sm"
            footer={footer}
        >
            <div className="space-y-5">
                {/* Motor de Narração */}
                <div>
                    <label className="text-sm font-semibold text-brown-700 block mb-2">
                        Motor de Voz
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            type="button"
                            onClick={() => setEngine('gemini_auto')}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                                engine === 'gemini_auto'
                                    ? 'bg-indigo-50 border-indigo-400 text-indigo-900 shadow-xs'
                                    : 'bg-white border-brown-200 text-brown-700 hover:bg-brown-50'
                            }`}
                        >
                            <div className="text-xs font-black flex items-center gap-1">
                                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                                Gemini TTS IA
                            </div>
                            <p className="text-[10px] opacity-80 mt-0.5">3.8 Flash / Lite TTS</p>
                        </button>
                        <button
                            type="button"
                            onClick={() => setEngine('browser')}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                                engine === 'browser'
                                    ? 'bg-amber-50 border-amber-400 text-amber-900 shadow-xs'
                                    : 'bg-white border-brown-200 text-brown-700 hover:bg-brown-50'
                            }`}
                        >
                            <div className="text-xs font-black">Navegador</div>
                            <p className="text-[10px] opacity-80 mt-0.5">Offline / Local</p>
                        </button>
                    </div>
                </div>

                {engine === 'gemini_auto' && (
                    <div className="space-y-3 bg-indigo-50/50 p-3 rounded-xl border border-indigo-100">
                        <div>
                            <label className="text-xs font-bold text-indigo-900 block mb-1">
                                Voz Neural Gemini
                            </label>
                            <select
                                value={geminiVoice}
                                onChange={(e) => setGeminiVoice(e.target.value)}
                                className="w-full p-2 border border-indigo-200 rounded-lg text-xs bg-white font-semibold"
                            >
                                {GEMINI_VOICES.map((v) => (
                                    <option key={v.value} value={v.value}>{v.label}</option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="text-xs font-bold text-indigo-900 block mb-1">
                                Seleção Inteligente de Modelo TTS
                            </label>
                            <select
                                value={ttsQuality}
                                onChange={(e) => setTtsQuality(e.target.value)}
                                className="w-full p-2 border border-indigo-200 rounded-lg text-xs bg-white font-semibold"
                            >
                                <option value="auto">Automático (Flash TTS p/ longos • Lite TTS p/ curtos)</option>
                                <option value="high">Alta Expressividade (gemini-3.8-flash-tts)</option>
                                <option value="lite">Máxima Velocidade (gemini-3.8-flash-lite-tts)</option>
                            </select>
                        </div>

                        {!apiKey && (
                            <p className="text-[10px] text-amber-700 font-semibold">
                                Sem chave API ativa, o narrador usa automaticamente a voz do navegador.
                            </p>
                        )}
                    </div>
                )}

                <div>
                    <div className="flex justify-between items-center mb-2">
                        <label className="text-sm font-semibold text-brown-700">
                            Voz do Navegador ({voices.length} encontradas)
                        </label>
                        <Button
                            onClick={() => {
                                const all = window.speechSynthesis.getVoices();
                                setVoices(all);
                            }}
                            variant="ghost"
                            className="text-xs h-auto py-1 px-2"
                            icon={RefreshCw}
                        >
                            Atualizar
                        </Button>
                    </div>
                    <select
                        value={selectedVoiceURI}
                        onChange={(e) => setSelectedVoiceURI(e.target.value)}
                        className="w-full p-2 border border-brown-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brown-500 focus:border-transparent"
                    >
                        {voices.map(v => {
                            const isNatural = v.name.includes('Natural') || v.name.includes('Neural') || v.name.includes('Online');
                            return (
                                <option key={v.voiceURI} value={v.voiceURI} className={isNatural ? 'font-bold text-green-700 bg-green-50' : ''}>
                                    {isNatural ? '✨ ' : ''}{v.name} ({v.lang}) {isNatural ? '- Ótima Qualidade' : ''}
                                </option>
                            );
                        })}
                    </select>
                    {voices.length === 0 && <p className="text-xs text-red-500 mt-1">Nenhuma voz detectada. Tente clicar em atualizar.</p>}
                </div>

                <div>
                    <div className="flex justify-between mb-2">
                        <label className="text-sm font-semibold text-brown-700">Velocidade</label>
                        <span className="text-xs text-brown-500">{rate}x</span>
                    </div>
                    <input
                        type="range"
                        min="0.5"
                        max="2"
                        step="0.1"
                        value={rate}
                        onChange={(e) => setRate(parseFloat(e.target.value))}
                        className="w-full h-2 bg-brown-200 rounded-lg appearance-none cursor-pointer accent-brown-600"
                    />
                </div>

                <div>
                    <div className="flex justify-between mb-2">
                        <label className="text-sm font-semibold text-brown-700">Tom (Agudo/Grave)</label>
                        <span className="text-xs text-brown-500">{pitch}</span>
                    </div>
                    <input
                        type="range"
                        min="0.5"
                        max="2"
                        step="0.1"
                        value={pitch}
                        onChange={(e) => setPitch(parseFloat(e.target.value))}
                        className="w-full h-2 bg-brown-200 rounded-lg appearance-none cursor-pointer accent-brown-600"
                    />
                </div>
            </div>
        </Modal>
    );
};
