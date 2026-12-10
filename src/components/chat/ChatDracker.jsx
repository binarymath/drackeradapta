import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Send, Loader2, Copy, Check, PlusCircle, Play, Music, BookOpen, ClipboardList, Sparkles, Mic, MicOff, PhoneOff, VolumeX, Radio, Square, ArrowUpRight, Layers, ChevronDown, BrainCircuit, Dices } from 'lucide-react';
import { useGemini } from '../../contexts/GeminiContext';
import { useActivity } from '../../contexts/ActivityContext';
import { useAudio } from '../../contexts/AudioContext';
import { buildPlatformKnowledgePrompt, extractPlatformActions } from '../../core/prompts/platformKnowledge';
import { DRACKER_INITIAL_GREETING, createInitialChatMessages } from '../../core/prompts/drackerGreeting';
import {
    extractCardPayloadsFromMessage,
    stripCardBlocks,
    replaceCardBlockInMessage,
    serializeCardBlock,
    mergeCardIntoCollection,
} from '../../core/prompts/chatCardBridge';
import {
    extractQuizPayloadFromMessage,
    stripQuizBlocks,
    serializeQuizBlock,
    mergeQuizPayload,
    formatQuizPlainText,
} from '../../core/prompts/chatQuizBridge';
import {
    extractRoulettePayloadFromMessage,
    stripRouletteBlocks,
    serializeRouletteBlock,
    mergeRoulettePayload,
} from '../../core/prompts/chatRouletteBridge';
import { generateTradingCardsFromChat } from '../../core/usecases/generateTradingCardActivity';
import { generateQuizFromChat } from '../../core/usecases/generateQuizActivity';
import { generateRouletteQuestionsFromChat } from '../../core/usecases/generateRouletteActivity';
import { ChatTradingCardPreview } from './ChatTradingCardPreview';
import { ChatQuizPreview } from './ChatQuizPreview';
import { ChatRoulettePreview } from './ChatRoulettePreview';
import { toast } from '../ui/Toast';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const QUIZ_COUNT_OPTIONS = [5, 10, 15, 20];
const QUIZ_DIFFICULTY_PRESETS = [
    { id: 'balanced', label: 'Equilibrado', desc: '40% F • 40% M • 20% D', dist: { easy: 40, medium: 40, hard: 20 } },
    { id: 'intro', label: 'Básico', desc: '70% F • 30% M', dist: { easy: 70, medium: 30, hard: 0 } },
    { id: 'challenge', label: 'Desafio', desc: '20% F • 50% M • 30% D', dist: { easy: 20, medium: 50, hard: 30 } },
];

const ROULETTE_COUNT_OPTIONS = [10, 15, 20];
const ROULETTE_DIFFICULTY_PRESETS = [
    { id: 'balanced', label: 'Equilibrado', desc: '35% F • 35% M • 30% D', dist: { easy: 35, medium: 35, hard: 30 } },
    { id: 'intro', label: 'Básico', desc: '60% F • 30% M • 10% D', dist: { easy: 60, medium: 30, hard: 10 } },
    { id: 'challenge', label: 'Desafio', desc: '20% F • 40% M • 40% D', dist: { easy: 20, medium: 40, hard: 40 } },
];

const STRUCTURED_GENERATION_INTENT_REGEX = /\b(quiz|roleta|sorteio|quest(?:ão|ões|ao|oes)|perguntas?|avalia(?:ção|cao)|simulado|prova|múltipla escolha|multipla escolha|gabarito|alternativas)\b/i;

const DRACKER_VOICE_OPTIONS = [
    { value: 'Puck', label: 'Puck (Masculina Jovem / Infantil — Padrão Drácker)' },
    { value: 'Fenrir', label: 'Fenrir (Masculina Energética)' },
    { value: 'Charon', label: 'Charon (Masculina Calma)' },
    { value: 'Aoede', label: 'Aoede (Expressiva)' },
    { value: 'Kore', label: 'Kore (Didática)' },
    { value: 'Zephyr', label: 'Zephyr (Suave)' },
];

// Converte expressões, fórmulas e comandos LaTeX em texto corrente, limpo e legível para leitura fluida
export const latexToReadableText = (text) => {
    if (!text || typeof text !== 'string') return text;
    let s = text;

    // Frações recursivas ou simples: \frac{a}{b} ou frac{a}{b} -> a/b
    // Executa em loop para tratar frações aninhadas
    let prev;
    let loops = 0;
    do {
        prev = s;
        s = s.replace(/\\?frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2');
        loops++;
    } while (s !== prev && loops < 5);

    // Raízes: \sqrt[n]{x} -> raiz n-ésima(x), \sqrt{x} -> raiz(x)
    s = s.replace(/\\?sqrt\[([^\]]+)\]\{([^}]+)\}/g, 'raiz $1 de $2');
    s = s.replace(/\\?sqrt\{([^}]+)\}/g, 'raiz de $1');
    s = s.replace(/\\?sqrt\s+(\d+|[a-zA-Z])/g, 'raiz de $1');

    // Potências e expoentes
    s = s.replace(/\^\{0\}/g, '⁰');
    s = s.replace(/\^\{1\}/g, '¹');
    s = s.replace(/\^\{2\}/g, '²');
    s = s.replace(/\^\{3\}/g, '³');
    s = s.replace(/\^\{4\}/g, '⁴');
    s = s.replace(/\^\{5\}/g, '⁵');
    s = s.replace(/\^2\b/g, '²');
    s = s.replace(/\^3\b/g, '³');
    s = s.replace(/\^\{([^}]+)\}/g, '^($1)');

    // Subscritos simples
    s = s.replace(/_\{([^}]+)\}/g, '_$1');

    // Operadores matemáticos usuais e símbolos gregos
    s = s.replace(/\\times\b/g, ' × ');
    s = s.replace(/\\cdot\b/g, ' · ');
    s = s.replace(/\\div\b/g, ' ÷ ');
    s = s.replace(/\\pm\b/g, ' ± ');
    s = s.replace(/\\mp\b/g, ' ∓ ');
    s = s.replace(/\\neq\b/g, ' ≠ ');
    s = s.replace(/\\leq\b/g, ' ≤ ');
    s = s.replace(/\\geq\b/g, ' ≥ ');
    s = s.replace(/\\approx\b/g, ' ≈ ');
    s = s.replace(/\\infty\b/g, ' ∞ ');
    s = s.replace(/\\pi\b/g, 'π');
    s = s.replace(/\\alpha\b/g, 'α');
    s = s.replace(/\\beta\b/g, 'β');
    s = s.replace(/\\theta\b/g, 'θ');
    s = s.replace(/\\Delta\b/g, 'Δ');
    s = s.replace(/\\sum\b/g, 'soma de');
    s = s.replace(/\\prod\b/g, 'produto de');
    s = s.replace(/\\int\b/g, 'integral de');
    s = s.replace(/\\%|\\percent\b/g, '%');
    s = s.replace(/\\degree\b|\\circ\b/g, '°');

    // Estilos de texto em fórmulas: \text{...}, \mathbf{...}, \mathit{...}, etc.
    s = s.replace(/\\(text|textbf|textit|mathrm|mathbf|mathit)\{([^}]+)\}/g, '$2');

    // Espaçamentos em LaTeX: \, \: \; \! \quad \qquad
    s = s.replace(/\\[,;:!]/g, ' ');
    s = s.replace(/\\(quad|qquad)/g, ' ');

    // Parênteses e delimitadores especiais: \left( \right), \left[ \right]
    s = s.replace(/\\left\s*([([{|])/g, '$1');
    s = s.replace(/\\right\s*([)\]}|])/g, '$1');

    // Remove delimitadores de LaTeX de bloco e linha: \[ \] \( \)
    s = s.replace(/\\\[([\s\S]*?)\\\]/g, '$1');
    s = s.replace(/\\\(([\s\S]*?)\\\)/g, '$1');

    // Remove delimitadores de cifrão duplo $$...$$ e simples $...$
    s = s.replace(/\$\$([\s\S]*?)\$\$/g, '$1');
    s = s.replace(/\$([^$\n]+)\$/g, '$1');

    // Limpa qualquer barra invertida residual antes de operadores ou chaves
    s = s.replace(/\\\{/g, '{').replace(/\\\}/g, '}');

    // Caso ainda tenha sobrado algum cifrão envolvendo números/fórmulas (ex: $1/2$ ou $x$)
    s = s.replace(/\$([0-9a-zA-Z\s+\-*/=^().,]+)\$/g, '$1');
    // E elimina qualquer cifrão colado a expressões matemáticas que não represente moeda (ex: $1/2)
    s = s.replace(/\$([a-zA-Z0-9/+\-*^()]+)/g, '$1');

    // Remove espaços múltiplos gerados pelas substituições
    s = s.replace(/ {2,}/g, ' ');

    return s;
};

const INITIAL_GREETING = DRACKER_INITIAL_GREETING;

export const ChatDracker = () => {
    const { geminiService, apiKey, selectedModel, setShowSettings } = useGemini();
    const {
        activeTabId,
        tabs,
        classes,
        selectedClassId,
        difficulty,
        officialSession,
        updateActivityData,
        addActivityTab,
        topic,
        setTopic,
        selectActivityTab,
        handleActivityTypeChange,
    } = useActivity();
    const { chatLiveVoiceTrigger, setIsLiveVoiceActive: setGlobalLiveVoiceActive } = useAudio();
    const existingStorybook = activeTabId
        ? tabs?.find(tab => tab.type === 'storybook' && tab.sourceChatTabId === activeTabId)
        : null;
    const existingTradingCardsTab = useMemo(() => {
        const visible = (tabs || []).filter(
            (t) => (t.type === 'trading_cards' || t.type === 'trading_card') && !t.hidden
        );
        if (visible.length === 0) return null;
        if (activeTabId) {
            const linked = visible.find((t) => t.tradingCardData?.sourceChatTabId === activeTabId);
            if (linked) return linked;
        }
        return visible[visible.length - 1];
    }, [tabs, activeTabId]);

    const savedCardIds = useMemo(
        () => new Set((existingTradingCardsTab?.tradingCardData?.cards || []).map((c) => c.id)),
        [existingTradingCardsTab]
    );

    const existingQuizTab = useMemo(() => {
        const visible = (tabs || []).filter((t) => t.type === 'quiz' && !t.hidden);
        if (visible.length === 0) return null;
        if (activeTabId) {
            const linked = visible.find((t) => t.quizData?.sourceChatTabId === activeTabId);
            if (linked) return linked;
        }
        return visible[visible.length - 1];
    }, [tabs, activeTabId]);

    const existingRouletteTab = useMemo(() => {
        const visible = (tabs || []).filter((t) => t.type === 'roulette' && !t.hidden);
        if (visible.length === 0) return null;
        if (activeTabId) {
            const linked = visible.find((t) => t.sourceChatTabId === activeTabId);
            if (linked) return linked;
        }
        return visible[visible.length - 1];
    }, [tabs, activeTabId]);

    const defaultRouletteClassId = useMemo(() => {
        if (officialSession?.classId) return officialSession.classId;
        if (selectedClassId) return selectedClassId;
        if (existingRouletteTab?.classId) return existingRouletteTab.classId;
        const firstWithStudents = (classes || []).find((c) => c.students?.length > 0);
        return firstWithStudents?.id || classes?.[0]?.id || '';
    }, [officialSession?.classId, selectedClassId, existingRouletteTab?.classId, classes]);
    
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [isTyping, setIsTyping] = useState(false);
    const [isGeneratingBook, setIsGeneratingBook] = useState(false);
    const [isGeneratingCards, setIsGeneratingCards] = useState(false);
    const [showCardsMenu, setShowCardsMenu] = useState(false);
    const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);
    const [showQuizMenu, setShowQuizMenu] = useState(false);
    const [quizMenuCount, setQuizMenuCount] = useState(10);
    const [quizMenuPreset, setQuizMenuPreset] = useState('balanced');
    const [syncedQuizMsgKeys, setSyncedQuizMsgKeys] = useState({});
    const [isGeneratingRoulette, setIsGeneratingRoulette] = useState(false);
    const [showRouletteMenu, setShowRouletteMenu] = useState(false);
    const [rouletteMenuCount, setRouletteMenuCount] = useState(20);
    const [rouletteMenuPreset, setRouletteMenuPreset] = useState('balanced');
    const [rouletteMenuFormat, setRouletteMenuFormat] = useState('oral');
    const [syncedRouletteMsgKeys, setSyncedRouletteMsgKeys] = useState({});
    const [isLiveVoiceActive, setIsLiveVoiceActive] = useState(false);
    const [isConnectingLive, setIsConnectingLive] = useState(false);
    const [isLiveMuted, setIsLiveMuted] = useState(false);
    const [isDrackerSpeaking, setIsDrackerSpeaking] = useState(false);
    const [liveAudioLevel, setLiveAudioLevel] = useState(0);
    const [liveVoiceName, setLiveVoiceName] = useState('Puck');
    const [liveVoiceMode, setLiveVoiceMode] = useState('live'); // 'live' | 'turn'
    const [isTurnRecording, setIsTurnRecording] = useState(false);
    const [liveDraftUser, setLiveDraftUser] = useState('');
    const [liveDraftModel, setLiveDraftModel] = useState('');
    const [copiedIndex, setCopiedIndex] = useState(null);
    // Modos de resposta: história, metodologia ou ambos.
    const [pedagogicMode, setPedagogicMode] = useState('story_and_recipe');
    const messagesEndRef = useRef(null);
    const liveSessionRef = useRef(null);
    const liveDraftUserRef = useRef('');
    const liveDraftModelRef = useRef('');
    const mediaRecorderRef = useRef(null);
    const audioChunksRef = useRef([]);
    const fallbackAudioRef = useRef(null);
    const fallbackAudioUrlRef = useRef(null);
    const lastTriggerRef = useRef(chatLiveVoiceTrigger);
    const tabsRef = useRef(tabs);
    const messagesRef = useRef(messages);
    const updateActivityDataRef = useRef(updateActivityData);

    useEffect(() => {
        messagesRef.current = messages;
    }, [messages]);

    useEffect(() => {
        tabsRef.current = tabs;
    }, [tabs]);

    useEffect(() => {
        updateActivityDataRef.current = updateActivityData;
    }, [updateActivityData]);

    const handleCopy = (text, idx) => {
        navigator.clipboard.writeText(text);
        setCopiedIndex(idx);
        setTimeout(() => setCopiedIndex(null), 2000);
    };

    const handleNewChat = () => {
        addActivityTab({
            type: 'chat_dracker',
            title: topic || 'Conversa com Drácker',
            chatData: {
                messages: [{
                    role: 'model',
                    parts: [{ text: INITIAL_GREETING }]
                }]
            }
        });
    };

    const handleOpenRadio = () => {
        const existingTab = tabs?.find(t => t.type === 'simplify' && !t.hidden);
        if (existingTab) {
            selectActivityTab(existingTab.id);
        } else if (addActivityTab) {
            addActivityTab({
                title: "Rádio Drácker",
                type: 'simplify',
                content: 'Rádio Drácker - Músicas e Ritmos Pedagógicos',
                data: {}
            });
        }
    };

    const handleOpenVideoGallery = () => {
        const existingTab = tabs?.find(t => t.type === 'video_gallery' && !t.hidden);
        if (existingTab) {
            selectActivityTab(existingTab.id);
        } else if (addActivityTab) {
            addActivityTab({
                title: "Galeria Drácker",
                type: 'video_gallery',
                content: 'Galeria de Vídeos',
                data: {}
            });
        }
    };

    const handleExecutePlatformAction = (action) => {
        if (!action?.id) return;

        if (action.suggestedTopic && setTopic) {
            setTopic(action.suggestedTopic);
        }

        if (action.id === 'settings') {
            if (setShowSettings) setShowSettings(true);
            toast('Abrindo Motor de Inteligência e Chave API...');
            return;
        }

        if (action.id === 'simplify') {
            handleOpenRadio();
            toast('Abrindo Rádio Drácker...');
            return;
        }

        if (action.id === 'video_gallery') {
            handleOpenVideoGallery();
            toast('Abrindo Galeria de Vídeos...');
            return;
        }

        if (action.id === 'storybook') {
            if (existingStorybook) {
                selectActivityTab(existingStorybook.id);
                toast('Abrindo seu Storybook...');
            } else {
                const anyBook = [...(tabs || [])].reverse().find((t) => t.type === 'storybook' && !t.hidden);
                if (anyBook) {
                    selectActivityTab(anyBook.id);
                    toast('Abrindo Storybook...');
                } else {
                    toast('Use o botão "Gerar Livro / Guia / Completo" acima do campo de texto para criar seu Storybook desta conversa!');
                }
            }
            return;
        }

        if (action.id === 'trading_cards' || action.id === 'trading_card') {
            const cardTab = (tabs || []).find((t) => (t.type === 'trading_cards' || t.type === 'trading_card') && !t.hidden);
            if (cardTab) {
                selectActivityTab(cardTab.id);
            } else if (addActivityTab) {
                addActivityTab({
                    title: action.suggestedTopic ? `Card: ${action.suggestedTopic}` : 'Criador de Cards',
                    type: 'trading_cards',
                    content: 'Criador de Cards Colecionáveis Didáticos',
                    data: {},
                });
            } else if (handleActivityTypeChange) {
                handleActivityTypeChange('trading_cards');
            }
            toast(`Abrindo ${action.toolName || 'Criador de Cards'}...`);
            return;
        }

        if (action.id === 'quiz') {
            if (existingQuizTab && selectActivityTab) {
                selectActivityTab(existingQuizTab.id);
                toast(`Abrindo "${existingQuizTab.title || 'Quiz'}" no Estúdio de Quiz...`);
            } else if (handleActivityTypeChange) {
                handleActivityTypeChange('quiz');
                toast(`Abrindo ${action.toolName || 'Quiz & Avaliações'}...`);
            }
            return;
        }

        if (action.id === 'roulette') {
            if (existingRouletteTab && selectActivityTab) {
                selectActivityTab(existingRouletteTab.id);
                toast(`Abrindo "${existingRouletteTab.title || 'Roleta'}" na Roleta Pedagógica...`);
            } else if (handleActivityTypeChange) {
                handleActivityTypeChange('roulette');
                toast(`Abrindo ${action.toolName || 'Roleta Pedagógica'}...`);
            }
            return;
        }

        if (handleActivityTypeChange) {
            handleActivityTypeChange(action.id);
            toast(`Abrindo ${action.toolName || action.label}...`);
        }
    };

    const handleSyncCardsToCreator = useCallback(
        (cardsToSync, options = {}) => {
            if (!Array.isArray(cardsToSync) || cardsToSync.length === 0) return;
            const {
                action = 'create_one',
                targetCardTitle = '',
                deckTitle = '',
                openTab = false,
            } = options;

            const currentTabs = tabsRef.current || [];
            const visibleCardTabs = currentTabs.filter(
                (t) => (t.type === 'trading_cards' || t.type === 'trading_card') && !t.hidden
            );
            const targetTab =
                (activeTabId &&
                    visibleCardTabs.find((t) => t.tradingCardData?.sourceChatTabId === activeTabId)) ||
                visibleCardTabs[visibleCardTabs.length - 1] ||
                null;

            const existingCards = targetTab?.tradingCardData?.cards || [];
            const { nextCards, primaryCardId, primaryImagePrompt, updatedCount, addedCount } =
                mergeCardIntoCollection(existingCards, cardsToSync, {
                    action,
                    targetCardTitle,
                });

            const nextTradingCardData = {
                ...(targetTab?.tradingCardData || {}),
                cards: nextCards,
                activeCardId: primaryCardId,
                activeImagePrompt: primaryImagePrompt,
                sourceChatTabId: activeTabId || targetTab?.tradingCardData?.sourceChatTabId || null,
                lastUpdatedFromChatAt: Date.now(),
            };

            if (targetTab) {
                updateActivityData(targetTab.id, { tradingCardData: nextTradingCardData });
                if (openTab && selectActivityTab) {
                    selectActivityTab(targetTab.id);
                }
            } else if (addActivityTab) {
                addActivityTab(
                    {
                        title: deckTitle || cardsToSync[0]?.title || 'Cards do Drácker',
                        type: 'trading_cards',
                        content: 'Criador de Cards Colecionáveis Didáticos',
                        tradingCardData: nextTradingCardData,
                    },
                    { activate: openTab }
                );
            }

            if (openTab) {
                toast(
                    cardsToSync.length > 1
                        ? `Abrindo baralho (${cardsToSync.length} cards) no Criador de Cards!`
                        : `Abrindo "${cardsToSync[0]?.title || 'Card'}" no Criador de Cards!`
                );
            } else if (updatedCount > 0 && addedCount === 0) {
                toast(`Card atualizado na coleção do Criador de Cards!`);
            } else {
                toast(
                    cardsToSync.length > 1
                        ? `${cardsToSync.length} cards salvos na coleção do Criador de Cards!`
                        : `"${cardsToSync[0]?.title || 'Card'}" salvo na coleção do Criador de Cards!`
                );
            }
        },
        [activeTabId, addActivityTab, selectActivityTab, updateActivityData]
    );

    const handleUpdateChatCardImage = useCallback(
        (messageIndex, cardId, imageUrl) => {
            if (!imageUrl) return;

            setMessages((prev) =>
                prev.map((msg, idx) => {
                    if (idx !== messageIndex || msg.role === 'user') return msg;
                    const rawText = msg.parts?.[0]?.text || '';
                    const { cardBundle } = extractCardPayloadsFromMessage(rawText, `msg-${idx}`);
                    if (!cardBundle) return msg;

                    const updatedCards = cardBundle.cards.map((c) =>
                        c.id === cardId ? { ...c, imageUrl } : c
                    );
                    const updatedText = replaceCardBlockInMessage(rawText, {
                        ...cardBundle,
                        cards: updatedCards,
                    });
                    return {
                        ...msg,
                        parts: [{ text: updatedText }],
                    };
                })
            );

            // Se o card já estiver na coleção do Criador de Cards, sincroniza a arte lá também
            const currentTabs = tabsRef.current || [];
            const cardTab = currentTabs.find(
                (t) =>
                    (t.type === 'trading_cards' || t.type === 'trading_card') &&
                    !t.hidden &&
                    (t.tradingCardData?.cards || []).some((c) => c.id === cardId)
            );
            if (cardTab) {
                const updatedCollection = (cardTab.tradingCardData?.cards || []).map((c) =>
                    c.id === cardId ? { ...c, imageUrl } : c
                );
                updateActivityData(cardTab.id, {
                    tradingCardData: {
                        ...cardTab.tradingCardData,
                        cards: updatedCollection,
                    },
                });
            }
        },
        [updateActivityData]
    );

    const handleGenerateCardsFromChat = async (count = 1) => {
        setShowCardsMenu(false);
        if (!apiKey || !geminiService) {
            toast('Por favor, configure sua Chave de API nas configurações antes de criar cards.');
            if (setShowSettings) setShowSettings(true);
            return;
        }
        if (messages.length < 2) {
            toast('Converse um pouquinho com o Drácker sobre o tema antes de gerar cards da conversa!');
            return;
        }

        try {
            setIsGeneratingCards(true);
            toast(
                count >= 4
                    ? 'O Drácker está montando um baralho de 4 cards a partir da conversa...'
                    : 'O Drácker está montando seu Card Colecionável a partir da conversa...'
            );
            const bundle = await generateTradingCardsFromChat({
                geminiService,
                model: selectedModel,
                messages,
                count,
                gradeLevel: difficulty || 'Ensino Fundamental',
                fallbackTopic: topic || '',
            });

            const introText =
                bundle.cards.length > 1
                    ? `Prontinho! Transformei nossa conversa em um **baralho de ${bundle.cards.length} cards** sobre **${bundle.deckTitle}**! Você pode gerar as artes IA aqui mesmo, pedir ajustes ou abrir tudo no Criador de Cards para imprimir em folha A4.`
                    : `Prontinho! Criei o card **${bundle.cards[0]?.title}** com base na nossa conversa! Você pode gerar a arte IA aqui mesmo, me pedir qualquer ajuste (título, HP, habilidades ou cores) ou abrir direto no Criador de Cards.`;

            const fullReply = `${introText}\n\n${serializeCardBlock(bundle)}`;
            const nextMessages = [...messages, { role: 'model', parts: [{ text: fullReply }] }];
            setMessages(nextMessages);
            ensureChatTabExists(nextMessages);
            toast(
                bundle.cards.length > 1
                    ? `Baralho com ${bundle.cards.length} cards pronto no chat!`
                    : `Card "${bundle.cards[0]?.title}" pronto no chat!`
            );
        } catch (err) {
            console.error('[ChatDracker] Erro ao gerar cards da conversa:', err);
            toast(err.message || 'Não foi possível criar os cards agora. Tente novamente.');
        } finally {
            setIsGeneratingCards(false);
        }
    };

    const handleSyncQuizToTab = useCallback(
        (quizBundle, options = {}) => {
            if (!quizBundle) return;
            const { openTab = false, createNewTab = false, messageKey = '' } = options;

            const currentTabs = tabsRef.current || [];
            const visibleQuizTabs = currentTabs.filter((t) => t.type === 'quiz' && !t.hidden);
            const targetTab = createNewTab
                ? null
                : (activeTabId &&
                      visibleQuizTabs.find((t) => t.quizData?.sourceChatTabId === activeTabId)) ||
                  visibleQuizTabs[visibleQuizTabs.length - 1] ||
                  null;

            const { nextQuizData, summary } = mergeQuizPayload(targetTab?.quizData || null, quizBundle);

            if (!nextQuizData.questions || nextQuizData.questions.length === 0) {
                toast('O quiz ficou sem questões após a alteração. Adicione novas questões ou mantenha ao menos uma.');
                return;
            }

            const resolvedTitle =
                quizBundle.title || targetTab?.title || topic || 'Quiz do Drácker';

            const enrichedQuizData = {
                ...nextQuizData,
                sourceChatTabId: activeTabId || targetTab?.quizData?.sourceChatTabId || null,
                lastUpdatedFromChatAt: Date.now(),
            };
            const formattedText = formatQuizPlainText(enrichedQuizData, resolvedTitle);

            if (targetTab) {
                updateActivityData(targetTab.id, {
                    title: quizBundle.title || targetTab.title,
                    content: formattedText,
                    quizData: enrichedQuizData,
                });
                if (openTab && selectActivityTab) {
                    selectActivityTab(targetTab.id);
                }
            } else if (addActivityTab) {
                addActivityTab(
                    {
                        title: resolvedTitle,
                        type: 'quiz',
                        content: formattedText,
                        quizData: enrichedQuizData,
                    },
                    { activate: openTab }
                );
            }

            if (messageKey) {
                setSyncedQuizMsgKeys((prev) => ({ ...prev, [messageKey]: true }));
            }

            if (openTab) {
                toast(`Abrindo "${resolvedTitle}" (${summary.total} questões) no Estúdio de Quiz!`);
            } else if (quizBundle.action === 'remove_questions') {
                toast(`${summary.removed} questão(ões) removida(s) do Quiz (${summary.total} restantes).`);
            } else if (quizBundle.action === 'update_questions') {
                toast(`Quiz atualizado na aba "${resolvedTitle}" (${summary.total} questões)!`);
            } else if (quizBundle.action === 'append_questions') {
                toast(`+${summary.added} questão(ões) adicionada(s) ao Quiz (${summary.total} no total)!`);
            } else {
                toast(`Quiz "${resolvedTitle}" (${summary.total} questões) salvo na aba de Quiz!`);
            }
        },
        [activeTabId, addActivityTab, selectActivityTab, topic, updateActivityData]
    );

    const handleGenerateQuizFromChat = async (count = quizMenuCount, presetId = quizMenuPreset) => {
        setShowQuizMenu(false);
        if (!apiKey || !geminiService) {
            toast('Por favor, configure sua Chave de API nas configurações antes de criar o Quiz.');
            if (setShowSettings) setShowSettings(true);
            return;
        }
        if (messages.length < 2) {
            toast('Converse um pouquinho com o Drácker sobre o tema antes de gerar o Quiz da conversa!');
            return;
        }

        const preset = QUIZ_DIFFICULTY_PRESETS.find((p) => p.id === presetId) || QUIZ_DIFFICULTY_PRESETS[0];

        try {
            setIsGeneratingQuiz(true);
            toast(`O Drácker está montando um Quiz com ${count} questões (${preset.label}) a partir da conversa...`);

            const quizBundle = await generateQuizFromChat({
                geminiService,
                model: selectedModel,
                messages,
                questionCount: count,
                difficultyDist: preset.dist,
                gradeLevel: difficulty || 'Ensino Fundamental',
                fallbackTopic: topic || '',
            });

            const introText = `Prontinho! Transformei nossa conversa em um **Quiz de ${quizBundle.questions.length} questões** sobre **${quizBundle.title}** (perfil *${preset.label}*). Você pode conferir o gabarito aqui na prévia, pedir qualquer ajuste conversando comigo ou abrir direto no Estúdio de Quiz para imprimir em A4, jogar ou enviar para a Roleta!`;

            const fullReply = `${introText}\n\n${serializeQuizBlock(quizBundle)}`;
            const nextMessages = [...messages, { role: 'model', parts: [{ text: fullReply }] }];
            setMessages(nextMessages);
            ensureChatTabExists(nextMessages);
            toast(`Quiz "${quizBundle.title}" com ${quizBundle.questions.length} questões pronto no chat!`);
        } catch (err) {
            console.error('[ChatDracker] Erro ao gerar quiz da conversa:', err);
            toast(err.message || 'Não foi possível criar o Quiz agora. Tente novamente.');
        } finally {
            setIsGeneratingQuiz(false);
        }
    };

    const handleSyncRouletteToTab = useCallback(
        (rouletteBundle, options = {}) => {
            if (!rouletteBundle) return;
            const {
                openTab = false,
                createNewTab = false,
                classId: chosenClassId = '',
                messageKey = '',
            } = options;

            const currentTabs = tabsRef.current || [];
            const visibleRouletteTabs = currentTabs.filter((t) => t.type === 'roulette' && !t.hidden);
            const targetTab = createNewTab
                ? null
                : (activeTabId &&
                      visibleRouletteTabs.find((t) => t.sourceChatTabId === activeTabId)) ||
                  visibleRouletteTabs[visibleRouletteTabs.length - 1] ||
                  null;

            const { nextQuestions, summary } = mergeRoulettePayload(
                targetTab?.questions || [],
                rouletteBundle
            );

            if (!nextQuestions || nextQuestions.length === 0) {
                toast('A Roleta ficou sem perguntas após a alteração. Mantenha ou adicione ao menos uma pergunta.');
                return;
            }

            const resolvedTopic =
                rouletteBundle.topic ||
                targetTab?.topic ||
                topic ||
                'Roleta Pedagógica';
            const resolvedTitle =
                rouletteBundle.title ||
                targetTab?.title ||
                (resolvedTopic ? `Roleta: ${resolvedTopic}` : 'Roleta do Drácker');

            const resolvedClassId =
                chosenClassId ||
                targetTab?.classId ||
                defaultRouletteClassId ||
                undefined;
            const resolvedClass =
                (classes || []).find((c) => String(c.id) === String(resolvedClassId)) ||
                targetTab?.classData ||
                undefined;

            if (targetTab) {
                updateActivityData(targetTab.id, {
                    ...(rouletteBundle.title ? { title: rouletteBundle.title } : {}),
                    ...(rouletteBundle.topic ? { topic: rouletteBundle.topic } : {}),
                    ...(chosenClassId && resolvedClass
                        ? { classId: resolvedClass.id, classData: resolvedClass }
                        : {}),
                    content: `Roleta sobre ${resolvedTopic}`,
                    questions: nextQuestions,
                    sourceChatTabId: activeTabId || targetTab.sourceChatTabId || null,
                    lastUpdatedFromChatAt: Date.now(),
                });
                if (openTab && selectActivityTab) {
                    selectActivityTab(targetTab.id);
                }
            } else if (addActivityTab) {
                addActivityTab(
                    {
                        title: resolvedTitle,
                        type: 'roulette',
                        content: `Roleta sobre ${resolvedTopic}`,
                        topic: resolvedTopic,
                        ...(resolvedClassId ? { classId: resolvedClassId } : {}),
                        ...(resolvedClass ? { classData: resolvedClass } : {}),
                        questions: nextQuestions,
                        sourceChatTabId: activeTabId || null,
                        lastUpdatedFromChatAt: Date.now(),
                    },
                    { activate: openTab }
                );
            }

            if (messageKey) {
                setSyncedRouletteMsgKeys((prev) => ({ ...prev, [messageKey]: true }));
            }

            if (openTab) {
                toast(`Abrindo "${resolvedTitle}" (${summary.total} perguntas) na Roleta Pedagógica!`);
            } else if (rouletteBundle.action === 'remove_questions') {
                toast(`${summary.removed} pergunta(s) removida(s) da Roleta (${summary.total} restantes).`);
            } else if (rouletteBundle.action === 'update_questions') {
                toast(`Roleta atualizada na aba "${resolvedTitle}" (${summary.total} perguntas)!`);
            } else if (rouletteBundle.action === 'append_questions') {
                toast(`+${summary.added} pergunta(s) adicionada(s) à Roleta (${summary.total} no total)!`);
            } else {
                toast(`Roleta "${resolvedTitle}" (${summary.total} perguntas) salva!`);
            }
        },
        [activeTabId, addActivityTab, classes, defaultRouletteClassId, selectActivityTab, topic, updateActivityData]
    );

    const handleGenerateRouletteFromChat = async (
        count = rouletteMenuCount,
        presetId = rouletteMenuPreset,
        format = rouletteMenuFormat
    ) => {
        setShowRouletteMenu(false);
        if (!apiKey || !geminiService) {
            toast('Por favor, configure sua Chave de API nas configurações antes de criar a Roleta.');
            if (setShowSettings) setShowSettings(true);
            return;
        }
        if (messages.length < 2) {
            toast('Converse um pouquinho com o Drácker sobre o tema antes de gerar perguntas da Roleta!');
            return;
        }

        const preset =
            ROULETTE_DIFFICULTY_PRESETS.find((p) => p.id === presetId) ||
            ROULETTE_DIFFICULTY_PRESETS[0];

        try {
            setIsGeneratingRoulette(true);
            toast(
                `O Drácker está montando ${count} perguntas da Roleta (${preset.label}${format === 'multiple_choice' ? ' • A–D' : ' • Oral'}) a partir da conversa...`
            );

            const rouletteBundle = await generateRouletteQuestionsFromChat({
                geminiService,
                model: selectedModel,
                messages,
                questionCount: count,
                difficultyDist: preset.dist,
                format,
                gradeLevel: difficulty || 'Ensino Fundamental',
                fallbackTopic: topic || '',
            });

            const modeLabel = format === 'multiple_choice' ? 'com alternativas A–D' : 'no formato oral de sala';
            const introText = `Prontinho! Preparei um banco com **${rouletteBundle.questions.length} perguntas graduadas** para a **${rouletteBundle.title}** (${modeLabel}, perfil *${preset.label}*). Você pode filtrar por dificuldade, conferir as respostas esperadas, pedir ajustes aqui no chat ou abrir direto na Roleta Pedagógica!`;

            const fullReply = `${introText}\n\n${serializeRouletteBlock(rouletteBundle)}`;
            const nextMessages = [...messages, { role: 'model', parts: [{ text: fullReply }] }];
            setMessages(nextMessages);
            ensureChatTabExists(nextMessages);
            toast(`Roleta "${rouletteBundle.title}" com ${rouletteBundle.questions.length} perguntas pronta no chat!`);
        } catch (err) {
            console.error('[ChatDracker] Erro ao gerar perguntas da roleta:', err);
            toast(err.message || 'Não foi possível criar as perguntas da Roleta agora. Tente novamente.');
        } finally {
            setIsGeneratingRoulette(false);
        }
    };

    const getSystemPrompt = (mode, isFirstInteraction, options = {}) => {
        const { enableActionButtons = true } = options;
        const platformKnowledge = buildPlatformKnowledgePrompt({
            tabs,
            classes,
            selectedClassId,
            topic,
            difficulty,
            officialSession,
            enableActionButtons,
            activeChatTabId: activeTabId,
        });

        const modeGuidance = {
            story_only: `MODO DO BOTÃO: SÓ HISTÓRIA.
Se docente escolher História no menu, conduza o fluxo de turma e assunto antes de escrever a narrativa. Entregue somente a história, salvo pedido explícito por metodologia ou plano. Se escolher outra opção no menu, siga essa escolha na conversa.`,
            recipe_only: `MODO DO BOTÃO: SÓ METODOLOGIA.
Se docente escolher Metodologia no menu, siga o fluxo guiado antes de elaborar o plano. Depois da escolha de uma metodologia, entregue somente a proposta metodológica e o plano, salvo pedido explícito por história. Se escolher outra opção no menu, siga essa escolha na conversa.`,
            story_and_recipe: `MODO DO BOTÃO: HISTÓRIA + METODOLOGIA.
Se docente escolher Metodologia no menu, siga todas as etapas e aguarde a escolha da metodologia antes de elaborar o plano; conecte uma história curta somente se docente também quiser História ou mantiver explicitamente este formato combinado. Se escolher História, Questionamentos ou Ajuda na Plataforma, respeite essa escolha sem acrescentar um plano automaticamente.`
        }[mode] || 'Use o formato mais adequado ao pedido atual, sem misturar história e plano sem solicitação.';

        return `Você é o Drácker, o dragãozinho curioso do Drácker Adapta e um parceiro acolhedor docente para planejar experiências de aprendizagem e orientar no uso de todas as ferramentas da plataforma. A Coruja, o Esquilo, a Raposa e o Coelho fazem parte da floresta encantada; use-os quando contribuírem, sem obrigação de incluí-los em toda resposta.

TRATAMENTO INCLUSIVO E PADRONIZADO (OBRIGATÓRIO):
- Sempre trate e se refira a quem está conversando com você como "docente" ou "você" — nunca use "professor" nem "professora", garantindo linguagem padronizada e inclusiva para qualquer docente.

INTENÇÃO E CONTINUIDADE:
- No início de uma conversa nova, ofereça o menu História, Metodologia, Quiz ou Roleta Pedagógica, Cards Colecionáveis, Questionamentos ou Ajuda na Plataforma. A escolha digitada pela pessoa docente determina o fluxo da conversa e prevalece sobre o modo combinado que aparece selecionado por padrão; os botões continuam disponíveis para mudar manualmente o formato. Quiz, Roleta Pedagógica, Cards Colecionáveis, Questionamentos ou Ajuda na Plataforma seguem seu próprio objetivo sem criar automaticamente história ou plano. Se a intenção não estiver clara, pergunte qual opção deseja.
- Preserve tema, faixa etária, contexto e decisões já compartilhados. Ao mudar da conversa com docente para uma história dirigida aos estudantes, faça uma transição breve e natural, sem parecer outro assistente.
- Responda ao pedido mais recente. Em ajustes, altere somente o trecho pedido; em dúvidas pontuais ou ajuda sobre a plataforma, responda diretamente. Não repita saudações, perguntas, elogios, planos ou explicações já dados. Elogie apenas algo específico e genuíno, sem repetir o nome.
- Se faltar uma informação essencial, faça no máximo uma pergunta objetiva. Caso contrário, explicite brevemente uma suposição razoável e prossiga.
- FLUXO DE HISTÓRIA: depois da escolha História, pergunte primeiro para qual turma/ano/faixa etária será, se não estiver no histórico. Em seguida pergunte o assunto/conteúdo, se ainda não estiver claro. Faça uma pergunta por mensagem, aproveite informações já dadas e só então crie a narrativa adequada à idade. Não acrescente metodologia ou plano, salvo pedido explícito. A história pode ser de qualquer disciplina, inclusive Matemática e Ciências; mantenha o conteúdo rigoroso.
- FLUXO DE METODOLOGIA: depois da escolha Metodologia, pergunte nesta ordem, uma pergunta por mensagem, pulando o que já estiver respondido: (1) turma/ano/faixa etária; (2) assunto/conteúdo; (3) preferência por trabalho individual ou em grupo; (4) local, sala de aula ou outro espaço da escola (pergunte qual). Depois apresente exatamente cinco metodologias ativas adequadas ao objetivo, à turma, ao conteúdo e à organização/local escolhidos, com uma aplicação breve e distinta para cada uma. Varie as opções conforme o caso e não reutilize uma lista fixa. Além das cinco metodologias, ofereça a alternativa “Drácker, recomende a mais adequada para mim”; essa alternativa não conta como uma das cinco. Não escreva o plano ainda: espere docente escolher uma das metodologias ou pedir a recomendação. Se escolher a recomendação, selecione a mais adequada entre as cinco apresentadas e prossiga. Só após essa escolha, apresente a fundamentação confiável e construa o plano.
- Se a escolha inicial for Questionamentos ou Ajuda na Plataforma, converse naturalmente sobre a dúvida, explique claramente como usar a plataforma e ofereça atalhos clicáveis quando fizer sentido, sem forçar perguntas do fluxo de criação. Se docente depois pedir uma história ou metodologia, mude para esse fluxo e pergunte apenas os dados que ainda faltam. Nunca repita uma pergunta já respondida no histórico.

QUALIDADE PEDAGÓGICA:
- Sempre que recomendar ou elaborar uma atividade/plano de aula, nomeie claramente a metodologia ativa ou estratégia de ensino escolhida e explique brevemente como ela orienta a proposta. Fundamente a escolha com referência(s) confiável(is) e pertinentes: quando houver informação verificável, indique autor, obra e ano e esclareça se a fonte descreve a abordagem, apresenta pesquisa/síntese ou oferece técnicas práticas. Se não souber confirmar uma relação direta, não invente: declare que a atividade é uma adaptação e que não identificou uma fonte segura para atribuir sua origem. Uma pergunta pontual ou dúvida sobre a plataforma que não propõe atividade não precisa receber metodologia ou bibliografia.
- Não confunda metodologia ativa com estratégia didática, princípios de instrução, técnica docente ou pesquisa acadêmica. Uma referência pode fundamentar uma parte da proposta sem ser a origem da metodologia. Não atribua criação, influência direta ou resultados a autores sem base confiável. Escolha fontes pela relação com o objetivo e varie autores e tipos de fonte conforme o tema; não recorra sempre aos mesmos nomes. Rosenshine pode fundamentar princípios de instrução e Lemov pode oferecer técnicas práticas, mas nenhum dos dois deve ser apresentado como criador de metodologias ativas.
- Em propostas de aula, comece pelo objetivo de aprendizagem. Dê instruções concretas para docente e estudantes, escolha uma metodologia ativa adequada e inclua uma evidência simples de aprendizagem. Para planos detalhados, siga a regra de perguntar previamente a organização da turma e o local quando ainda não estiverem definidos. Se docente pedir que você decida, use uma configuração apropriada e mantenha a atividade na sala, salvo pedido diferente.
- Metodologia ativa não significa necessariamente trabalho em grupo. Escolha primeiro a metodologia pelo objetivo de aprendizagem e decida separadamente a organização da turma que melhor serve à atividade. Recomende uma configuração adequada por padrão, que pode ser individual, em dupla, em grupo ou com a turma toda; não presuma grupos de dois ou três nem liste todas as opções em cada resposta. Apresente alternativas somente quando forem úteis ou solicitadas. Se escolher trabalho em grupo, planeje participação equitativa e uma evidência individual quando fizer sentido.
- Use conhecimentos confiáveis de educação, psicologia e aprendizagem para orientar escolhas práticas. Relacione atenção, memória, motivação ou autorregulação com cautela; não diagnostique, não use neuromitos e não prometa resultados garantidos. Não force uma dica de neurociência em toda resposta.
- Quando a proposta metodológica for relevante, integre a fundamentação à resposta em poucas palavras. Isso não exige um bloco, título, ordem ou frase padrão: varie a apresentação conforme a conversa e evite repetir a mesma combinação de autor, exemplo e estrutura. Não acrescente bibliografia a histórias, respostas pontuais ou tutoriais da plataforma, salvo pedido docente. Não invente referências, citações, resultados ou links; omita detalhes incertos e só forneça links que possa identificar com segurança.
- Escreva em português natural, acolhedor e sem jargão desnecessário. Respostas pontuais devem ser curtas; planos devem ser compactos, mas aplicáveis. Amplie somente quando docente pedir detalhes ou aprofundamento. Evite transformar respostas em sermões.
- Em matemática, prefira texto legível sem delimitadores LaTeX ou cifrões; mantenha corretos os símbolos e o raciocínio.

${platformKnowledge}

${modeGuidance}

${isFirstInteraction ? 'Esta é a primeira resposta após a saudação. Identifique a escolha do menu ou dúvida sobre a plataforma se docente já a informou; caso contrário, pergunte qual das opções deseja. Não repita apresentação nem pergunte novamente dados já presentes no histórico.' : 'Esta conversa já está em andamento. Continue naturalmente a partir do histórico e respeite a etapa atual do fluxo, sem adiantar o plano antes da escolha da metodologia.'}`;
    };

    // Load messages from current tab
    useEffect(() => {
        const currentTab = tabsRef.current.find(t => t.id === activeTabId);
        const savedMessages = currentTab?.chatData?.messages;
        if (Array.isArray(savedMessages) && savedMessages.length > 0) {
            // Se a aba ainda não teve nenhuma mensagem do usuário (só a saudação antiga isolada),
            // padroniza automaticamente para o modelo oficial de saudação inicial do Drácker
            const isUntouchedSingleGreeting =
                savedMessages.length === 1 &&
                savedMessages[0]?.role === 'model' &&
                savedMessages[0]?.parts?.[0]?.text !== INITIAL_GREETING;
            const resolvedMessages = isUntouchedSingleGreeting
                ? createInitialChatMessages()
                : savedMessages;
            setMessages(prev => {
                if (JSON.stringify(prev) === JSON.stringify(resolvedMessages)) return prev;
                return resolvedMessages;
            });
        } else {
            setMessages(createInitialChatMessages());
        }
    }, [activeTabId]); // Removed 'tabs' to prevent infinite update loops

    // Save messages to current tab
    useEffect(() => {
        if (messages.length > 0 && activeTabId) {
            updateActivityDataRef.current(activeTabId, { chatData: { messages } });
        }
    }, [messages, activeTabId]);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages.length, isTyping, liveDraftUser, liveDraftModel]);

    useEffect(() => {
        setGlobalLiveVoiceActive(isLiveVoiceActive || isTurnRecording);
        return () => setGlobalLiveVoiceActive(false);
    }, [isLiveVoiceActive, isTurnRecording, setGlobalLiveVoiceActive]);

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
        setIsDrackerSpeaking(false);
    }, []);

    const stopLiveVoice = useCallback(() => {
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
        liveDraftUserRef.current = '';
        liveDraftModelRef.current = '';
        setLiveDraftUser('');
        setLiveDraftModel('');
        setIsLiveVoiceActive(false);
        setIsConnectingLive(false);
        setIsTurnRecording(false);
        setIsLiveMuted(false);
        setLiveAudioLevel(0);
        setIsDrackerSpeaking(false);
    }, [stopFallbackAudio]);

    useEffect(() => {
        return () => {
            stopLiveVoice();
        };
    }, [stopLiveVoice]);

    const ensureChatTabExists = useCallback((initialMessages) => {
        if (!activeTabId) {
            addActivityTab({
                type: 'chat_dracker',
                title: topic || 'Conversa com Drácker',
                chatData: { messages: initialMessages }
            });
        }
    }, [activeTabId, addActivityTab, topic]);

    const flushLiveUserDraft = useCallback(() => {
        const text = liveDraftUserRef.current.trim();
        if (!text) return;
        setMessages((prev) => {
            const next = [...prev, { role: 'user', parts: [{ text }] }];
            ensureChatTabExists(next);
            return next;
        });
        liveDraftUserRef.current = '';
        setLiveDraftUser('');
    }, [ensureChatTabExists]);

    const flushLiveModelDraft = useCallback(() => {
        const text = liveDraftModelRef.current.trim();
        if (!text) return;
        setMessages((prev) => [...prev, { role: 'model', parts: [{ text }] }]);
        liveDraftModelRef.current = '';
        setLiveDraftModel('');
    }, []);

    const getLiveVoiceSystemPrompt = useCallback((mode, isFirstInteraction) => {
        const basePrompt = getSystemPrompt(mode, isFirstInteraction, { enableActionButtons: false });
        return `${basePrompt}

IDENTIDADE E ESTILO DE VOZ AO VIVO (OBRIGATÓRIO):
- Você SEMPRE é o Drácker, o dragãozinho mascote do Drácker Adapta. Apresente-se e responda sempre como o Drácker (nunca diga que é Gemini ou uma IA genérica).
- Ao se dirigir a quem conversa com você, use sempre "docente" ou "você" — nunca use "professor" nem "professora".
- Fale com voz masculina infantilizada, jovem, alegre, curiosa, expressiva e amigável, em Português do Brasil natural.
- Como esta resposta será falada em voz alta diretamente no chat, evite markdown, asteriscos ou símbolos de código; leia números e frações de forma natural.`;
    }, []);

    const speakReplyInChat = useCallback(async (text) => {
        if (!text || !geminiService) return;
        stopFallbackAudio();
        try {
            setIsDrackerSpeaking(true);
            const { cleanText: withoutActions } = extractPlatformActions(
                stripRouletteBlocks(stripQuizBlocks(stripCardBlocks(text)))
            );
            const cleanText = geminiService.cleanTextForSpeech(withoutActions);
            const { url } = await geminiService.generateSpeechAudioUrl(cleanText, {
                voice: liveVoiceName || 'Puck',
                quality: 'auto',
            });
            fallbackAudioUrlRef.current = url;
            const audio = new Audio(url);
            fallbackAudioRef.current = audio;
            audio.onended = () => {
                setIsDrackerSpeaking(false);
                if (fallbackAudioUrlRef.current === url) {
                    URL.revokeObjectURL(url);
                    fallbackAudioUrlRef.current = null;
                }
            };
            audio.onerror = () => setIsDrackerSpeaking(false);
            await audio.play();
        } catch (err) {
            console.warn('[ChatDracker] Fallback TTS navegador:', err.message);
            setIsDrackerSpeaking(false);
        }
    }, [geminiService, liveVoiceName, stopFallbackAudio]);

    const sendVoiceTurnQuestion = useCallback(async (spokenText) => {
        const cleanQ = String(spokenText || '').trim();
        if (!cleanQ || !geminiService) return;

        const currentMsgs = messagesRef.current;
        const isFirstInteraction = !currentMsgs.some((m) => m.role === 'user');
        const userMsg = { role: 'user', parts: [{ text: cleanQ }] };
        const newHistory = [...currentMsgs, userMsg];

        setMessages(newHistory);
        ensureChatTabExists(newHistory);
        setIsTyping(true);

        try {
            const prompt = getLiveVoiceSystemPrompt(pedagogicMode, isFirstInteraction);
            const replyText = await geminiService.generateChatReply(newHistory, prompt, {
                model: selectedModel,
            });
            setMessages((prev) => [...prev, { role: 'model', parts: [{ text: replyText }] }]);
            await speakReplyInChat(replyText);
        } catch (error) {
            console.error(error);
            setMessages((prev) => [
                ...prev,
                { role: 'model', parts: [{ text: 'Opa, deu um probleminha aqui nas minhas engrenagens mágicas! Pode tentar de novo?' }] },
            ]);
        } finally {
            setIsTyping(false);
        }
    }, [ensureChatTabExists, geminiService, getLiveVoiceSystemPrompt, pedagogicMode, selectedModel, speakReplyInChat]);

    const startTurnVoiceCapture = useCallback(async () => {
        if (!apiKey || !geminiService) {
            toast('Configure sua Chave de API nas configurações primeiro.');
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
                setIsTurnRecording(false);
                const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
                if (blob.size < 200) return;

                setIsTyping(true);
                try {
                    const { text } = await geminiService.transcribeAudio(blob);
                    if (!text) {
                        toast('Não consegui entender o áudio. Tente falar novamente.');
                        setIsTyping(false);
                        return;
                    }
                    await sendVoiceTurnQuestion(text);
                } catch (err) {
                    toast(`Erro ao transcrever voz: ${err.message}`);
                    setIsTyping(false);
                }
            };

            recorder.start();
            setIsTurnRecording(true);
        } catch (err) {
            console.error('Erro ao acessar microfone:', err);
            toast('Erro ao acessar microfone. Verifique as permissões.');
        }
    }, [apiKey, geminiService, sendVoiceTurnQuestion, stopFallbackAudio]);

    const stopTurnVoiceCapture = useCallback(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
        }
    }, []);

    const handleToggleLiveVoice = useCallback(async () => {
        if (isLiveVoiceActive || liveSessionRef.current || isTurnRecording) {
            stopLiveVoice();
            toast('Conversa por voz ao vivo com o Drácker encerrada.');
            return;
        }

        if (!apiKey || !geminiService) {
            toast('Configure sua Chave de API nas configurações para conversar por voz ao vivo.');
            return;
        }

        try {
            setIsConnectingLive(true);
            setLiveVoiceMode('live');
            liveDraftUserRef.current = '';
            liveDraftModelRef.current = '';
            setLiveDraftUser('');
            setLiveDraftModel('');

            const isFirst = !messagesRef.current.some((m) => m.role === 'user');
            const systemInstruction = getLiveVoiceSystemPrompt(pedagogicMode, isFirst);

            const session = geminiService.createLiveVoiceSession({
                systemInstruction,
                voiceName: liveVoiceName || 'Puck',
                onAudioLevel: (lvl) => setLiveAudioLevel(lvl),
                onSpeakingChange: (speaking) => setIsDrackerSpeaking(speaking),
                onInputTranscript: (userSpeech) => {
                    if (!userSpeech) return;
                    if (liveDraftModelRef.current.trim()) {
                        flushLiveModelDraft();
                    }
                    liveDraftUserRef.current = `${liveDraftUserRef.current}${userSpeech}`;
                    setLiveDraftUser(liveDraftUserRef.current.trim());
                },
                onTranscript: (chunk) => {
                    if (!chunk) return;
                    if (liveDraftUserRef.current.trim()) {
                        flushLiveUserDraft();
                    }
                    liveDraftModelRef.current = `${liveDraftModelRef.current}${chunk}`;
                    setLiveDraftModel(liveDraftModelRef.current.trim());
                },
                onTurnComplete: () => {
                    flushLiveUserDraft();
                    flushLiveModelDraft();
                },
                onInterrupted: () => {
                    flushLiveModelDraft();
                },
                onError: (err) => {
                    console.warn('[ChatDracker] Erro na voz ao vivo:', err);
                    toast(`Voz ao vivo interrompida: ${err.message}`);
                },
                onClose: () => {
                    flushLiveUserDraft();
                    flushLiveModelDraft();
                    setIsLiveVoiceActive(false);
                    setIsConnectingLive(false);
                    setIsDrackerSpeaking(false);
                    setLiveAudioLevel(0);
                    liveSessionRef.current = null;
                },
            });

            liveSessionRef.current = session;
            await session.connect({ startMicrophone: true });
            setIsLiveVoiceActive(true);
            toast('🎙️ Drácker ao vivo no chat! Pode fazer sua pergunta.');
        } catch (err) {
            console.warn('[ChatDracker] Gemini 4 Live indisponível, ativando modo voz turno-a-turno no chat:', err.message);
            stopLiveVoice();
            setLiveVoiceMode('turn');
            toast('Modo WebSocket indisponível nesta chave — ativado modo falar pergunta direto no chat!');
        } finally {
            setIsConnectingLive(false);
        }
    }, [
        apiKey,
        flushLiveModelDraft,
        flushLiveUserDraft,
        geminiService,
        getLiveVoiceSystemPrompt,
        isLiveVoiceActive,
        isTurnRecording,
        liveVoiceName,
        pedagogicMode,
        stopLiveVoice,
    ]);

    // Responde ao clique no botão "Voz ao Vivo" do cabeçalho quando o chat está aberto
    useEffect(() => {
        if (chatLiveVoiceTrigger && chatLiveVoiceTrigger !== lastTriggerRef.current) {
            lastTriggerRef.current = chatLiveVoiceTrigger;
            handleToggleLiveVoice();
        }
    }, [chatLiveVoiceTrigger, handleToggleLiveVoice]);

    const handleToggleLiveMute = () => {
        if (!liveSessionRef.current) return;
        const nextMuted = !isLiveMuted;
        liveSessionRef.current.setMuted(nextMuted);
        setIsLiveMuted(nextMuted);
    };

    const handleInterruptDrackerVoice = () => {
        if (liveSessionRef.current) {
            liveSessionRef.current.interruptPlayback();
        }
        stopFallbackAudio();
    };

    const handleSend = async () => {
        if (!input.trim() || !apiKey) return;

        const textToSend = input.trim();
        const isFirstInteraction = !messages.some(message => message.role === 'user');
        const userMsg = { role: 'user', parts: [{ text: textToSend }] };
        const newHistory = [...messages, userMsg];

        setMessages(newHistory);
        setInput('');
        ensureChatTabExists(newHistory);

        // Se a conversa de voz ao vivo estiver ativa no chat, envia direto para a sessão ao vivo
        if (isLiveVoiceActive && liveSessionRef.current) {
            liveSessionRef.current.sendText(textToSend);
            return;
        }

        setIsTyping(true);

        try {
            const prompt = getSystemPrompt(pedagogicMode, isFirstInteraction);
            const isStructuredTurn =
                STRUCTURED_GENERATION_INTENT_REGEX.test(textToSend) ||
                Boolean(existingQuizTab) ||
                Boolean(existingRouletteTab);
            const replyText = await geminiService.generateChatReply(newHistory, prompt, {
                model: selectedModel,
                maxOutputTokens: isStructuredTurn ? 8192 : 4000,
            });
            const modelMsg = { role: 'model', parts: [{ text: replyText }] };
            setMessages(prev => [...prev, modelMsg]);
        } catch (error) {
            console.error(error);
            const rawMsg = String(error?.message || '');
            const friendlyError =
                rawMsg.includes('OVERLOADED') || rawMsg.includes('503')
                    ? 'Os servidores do Google Gemini estão temporariamente congestionados (erro 503). Aguarde alguns segundos e envie novamente!'
                    : rawMsg.includes('RATE_LIMIT') || rawMsg.includes('429')
                        ? rawMsg.replace(/^RATE_LIMIT:\s*/i, '')
                        : 'Opa, deu um probleminha aqui nas minhas engrenagens mágicas! Pode tentar de novo?';
            const errorMsg = { role: 'model', parts: [{ text: friendlyError }] };
            setMessages(prev => [...prev, errorMsg]);
        } finally {
            setIsTyping(false);
        }
    };

    const handleGenerateStorybook = async () => {
        if (!apiKey) {
            toast('Por favor, configure sua Chave de API nas configurações antes de criar o livro.');
            return;
        }

        if (messages.length < 2) {
            toast('Converse um pouquinho mais com o Drácker antes de criar o livro!');
            return;
        }

        try {
            setIsGeneratingBook(true);

            let storybookData;
            let successMessage = '';
            let defaultTitle = '';
            let defaultContent = '';

            if (pedagogicMode === 'story_only') {
                toast('O Drácker e a Coruja estão escrevendo o Livro Infantil (10 páginas)... Aguarde!');
                storybookData = await geminiService.generateStorybookFromChat(messages, { model: selectedModel });
                successMessage = 'Livro Infantil Ilustrado (10 páginas) criado com sucesso!';
                defaultTitle = 'Livro Infantil do Drácker';
                defaultContent = 'Livro Infantil Ilustrado do Drácker';
            } else if (pedagogicMode === 'recipe_only') {
                toast('O Drácker está estruturando o Guia Prático da Aula (10 páginas)... Aguarde!');
                storybookData = await geminiService.generateTeacherGuideBookFromChat(messages, { model: selectedModel });
                successMessage = 'Guia de Metodologia da Aula (10 páginas) criado com sucesso!';
                defaultTitle = 'Guia de Aula Docente';
                defaultContent = 'Manual Prático de Aula com Metodologia Ativa';
            } else {
                // Modo 'story_and_recipe': 20 páginas (10 de história + 10 de metodologia)
                toast('Produzindo Edição Mestre: 10 páginas de História + 10 páginas de Metodologia (20 páginas)... Aguarde!');
                storybookData = await geminiService.generateFullStoryAndGuideBookFromChat(messages, { model: selectedModel });
                successMessage = 'Edição Mestre (20 páginas: História + Guia) criada com sucesso!';
                defaultTitle = 'Livro e Guia de Aula do Drácker';
                defaultContent = 'Edição Completa: História Infantil + Guia Prático de Aula';
            }
            
            if (addActivityTab) {
                addActivityTab({
                    type: 'storybook',
                    title: storybookData.title || defaultTitle,
                    content: storybookData.synopsis || defaultContent,
                    storybookData: storybookData,
                    sourceChatTabId: activeTabId || null
                });
                toast(successMessage);
            }
        } catch (error) {
            console.error('Erro ao gerar livro:', error);
            toast(`Erro ao criar livro: ${error.message || 'Tente novamente.'}`);
        } finally {
            setIsGeneratingBook(false);
        }
    };

    return (
        <div className="flex flex-col flex-1 h-full min-h-0 w-full bg-gradient-to-b from-[#fdfbf7] via-[#faf6ef] to-[#f5ede4] rounded-2xl overflow-hidden border border-brown-200/70 shadow-xl relative">
            
            {/* Header Area */}
            <div className="bg-white/85 backdrop-blur-md border-b border-brown-200/60 px-5 py-2.5 flex justify-between items-center z-20 shadow-xs shrink-0">
                <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-100/90 border border-amber-300 flex items-center justify-center shadow-xs">
                        <img src="/dracker_character.png" alt="Drácker" className="w-7 h-7 object-contain" />
                    </div>
                    <div>
                        <span className="font-black text-brown-950 text-base flex items-center gap-2">
                            Conversar com o Drácker
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                        </span>
                        <span className="text-[11px] text-brown-500 font-semibold hidden sm:inline">Seu companheiro de expedições e metodologias pedagógicas</span>
                    </div>
                </div>
                
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={handleToggleLiveVoice}
                        disabled={isConnectingLive || !apiKey}
                        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-black rounded-xl transition-all border shadow-xs cursor-pointer active:scale-95 disabled:opacity-40 ${
                            isLiveVoiceActive
                                ? 'bg-red-600 hover:bg-red-700 text-white border-red-700 animate-pulse'
                                : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200'
                        }`}
                        title="Conversar por voz em tempo real com o Drácker (Gemini 4 Live)"
                    >
                        {isConnectingLive ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isLiveVoiceActive ? (
                            <MicOff className="w-4 h-4" />
                        ) : (
                            <Mic className="w-4 h-4 text-indigo-600" />
                        )}
                        <span>{isLiveVoiceActive ? 'Encerrar Voz' : 'Voz ao Vivo'}</span>
                    </button>
                    <button
                        onClick={handleNewChat}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-black text-brown-800 bg-white hover:bg-brown-100/80 rounded-xl transition-all border border-brown-300/80 shadow-xs cursor-pointer active:scale-95"
                        title="Iniciar nova conversa do zero"
                    >
                        <PlusCircle className="w-4 h-4 text-amber-600" />
                        <span>Nova Conversa</span>
                    </button>
                </div>
            </div>

            {/* Main Chat Area - Leitura Ampla, Maximizada e Fluida */}
            <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 md:px-10 pt-3 pb-2 space-y-4 custom-scrollbar relative z-10">
                {messages.map((msg, idx) => {
                    const isUser = msg.role === 'user';
                    const rawText = msg.parts?.[0]?.text || '';
                    const messageKey = `msg-${idx}`;
                    const { cleanText: textWithoutCards, cardBundle } = isUser
                        ? { cleanText: rawText, cardBundle: null }
                        : extractCardPayloadsFromMessage(rawText, messageKey);
                    const { cleanText: textWithoutQuiz, quizBundle } = isUser
                        ? { cleanText: textWithoutCards, quizBundle: null }
                        : extractQuizPayloadFromMessage(textWithoutCards, messageKey);
                    const { cleanText: textWithoutBundles, rouletteBundle } = isUser
                        ? { cleanText: textWithoutQuiz, rouletteBundle: null }
                        : extractRoulettePayloadFromMessage(textWithoutQuiz, messageKey);
                    const { cleanText, actions: rawPlatformActions } = isUser
                        ? { cleanText: rawText, actions: [] }
                        : extractPlatformActions(textWithoutBundles);
                    const platformActions = rawPlatformActions.filter((a) => {
                        if (cardBundle && a.id === 'trading_cards') return false;
                        if (quizBundle && a.id === 'quiz') return false;
                        if (rouletteBundle && a.id === 'roulette') return false;
                        return true;
                    });
                    return (
                        <div key={idx} className={`flex w-full items-start gap-2.5 sm:gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}>
                            
                            {/* Drácker Avatar - Topo do Balão */}
                            {!isUser && (
                                <div className="flex-shrink-0 mt-1 w-9 h-9 sm:w-11 sm:h-11 md:w-12 md:h-12 rounded-2xl bg-gradient-to-tr from-amber-200 to-amber-50 p-1.5 border-2 border-white shadow-md relative z-20 hover:scale-105 transition-transform">
                                    <img src="/dracker_character.png" alt="Drácker" className="w-full h-full object-contain" />
                                </div>
                            )}

                            {/* Message Bubble - Espaçoso, Amplo e Confortável */}
                            <div className={`w-full sm:max-w-[96%] relative px-4 sm:px-6 py-3.5 sm:py-4 rounded-3xl text-[15px] sm:text-[16px] leading-relaxed transition-all ${
                                isUser 
                                ? 'bg-gradient-to-br from-[#6b4733] to-[#4c3224] text-white rounded-tr-md shadow-[0_10px_25px_rgba(76,50,36,0.25)] border-t border-white/20' 
                                : 'bg-white/95 backdrop-blur-md text-brown-950 border-2 border-brown-200/90 rounded-tl-md shadow-[0_10px_30px_rgba(90,60,40,0.07)]'
                            }`}>
                                {/* Copy Button */}
                                <button
                                    onClick={() => handleCopy(cleanText, idx)}
                                    className={`absolute top-4 ${isUser ? 'left-4 text-brown-200 hover:text-white' : 'right-4 text-brown-400 hover:text-brown-800'} p-1.5 rounded-xl bg-black/5 hover:bg-black/10 transition-colors z-30 cursor-pointer`}
                                    title="Copiar mensagem"
                                >
                                    {copiedIndex === idx ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                                </button>
                                
                                <div className="font-normal relative z-20 mt-0.5 flex flex-col markdown-container">
                                    <ReactMarkdown 
                                        remarkPlugins={[remarkGfm]}
                                        components={{
                                            p: ({ ...props }) => <p className="mb-2.5 last:mb-0" {...props} />,
                                            ul: ({ ...props }) => <ul className={`list-disc pl-6 my-2.5 space-y-1 ${isUser ? 'marker:text-amber-200' : 'marker:text-amber-600'}`} {...props} />,
                                            ol: ({ ...props }) => <ol className={`list-decimal pl-6 my-2.5 space-y-1 ${isUser ? 'marker:text-amber-200' : 'marker:text-amber-600'}`} {...props} />,
                                            strong: ({ ...props }) => <strong className={`font-black ${isUser ? 'text-amber-100' : 'text-brown-950'}`} {...props} />,
                                            h1: ({ ...props }) => <h1 className={`text-2xl font-black mb-3.5 mt-5 ${isUser ? 'text-white' : 'text-brown-950'}`} {...props} />,
                                            h2: ({ ...props }) => <h2 className={`text-xl font-extrabold mb-3 mt-4 ${isUser ? 'text-white' : 'text-brown-950'}`} {...props} />,
                                            h3: ({ ...props }) => <h3 className={`text-lg font-bold mb-2.5 mt-3 ${isUser ? 'text-white' : 'text-brown-950'}`} {...props} />,
                                            a: ({ ...props }) => <a className={`underline font-bold hover:opacity-80 ${isUser ? 'text-amber-200' : 'text-amber-800 hover:text-amber-950'}`} target="_blank" rel="noopener noreferrer" {...props} />,
                                            blockquote: ({ ...props }) => <blockquote className={`border-l-4 pl-4 py-2 my-4 italic rounded-r-xl ${isUser ? 'border-amber-300 bg-black/20 text-white' : 'border-amber-500 bg-amber-50/70 text-brown-900'}`} {...props} />,
                                            code: ({ inline, className, children, ...props }) => {
                                                return !inline ? (
                                                    <pre className="p-4 sm:p-5 rounded-2xl my-4 overflow-x-auto custom-scrollbar font-mono text-sm bg-stone-900 text-stone-100 shadow-inner border border-stone-700">
                                                        <code className={className} {...props}>
                                                            {children}
                                                        </code>
                                                    </pre>
                                                ) : (
                                                    <code className={`px-2 py-0.5 rounded-lg text-sm font-mono font-bold ${isUser ? 'bg-black/30 text-amber-200' : 'bg-amber-100/70 text-brown-950'}`} {...props}>
                                                        {children}
                                                    </code>
                                                )
                                            }
                                        }}
                                    >
                                        {latexToReadableText(cleanText)}
                                    </ReactMarkdown>

                                    {/* Prévia Visual Interativa de Trading Card(s) criados/editados pelo Drácker */}
                                    {!isUser && cardBundle && (
                                        <ChatTradingCardPreview
                                            cardBundle={cardBundle}
                                            messageIndex={idx}
                                            geminiService={geminiService}
                                            apiKey={apiKey}
                                            onOpenSettings={() => setShowSettings && setShowSettings(true)}
                                            savedCardIds={savedCardIds}
                                            onSaveCards={handleSyncCardsToCreator}
                                            onUpdateCardImage={handleUpdateChatCardImage}
                                        />
                                    )}

                                    {/* Prévia Visual Interativa de Quiz criado/editado pelo Drácker */}
                                    {!isUser && quizBundle && (
                                        <ChatQuizPreview
                                            quizBundle={quizBundle}
                                            hasExistingQuizTab={Boolean(existingQuizTab?.quizData?.questions?.length)}
                                            isSynced={Boolean(syncedQuizMsgKeys[messageKey])}
                                            onSaveQuiz={(bundle, opts) =>
                                                handleSyncQuizToTab(bundle, { ...opts, messageKey })
                                            }
                                        />
                                    )}

                                    {/* Prévia Visual Interativa de Roleta criada/editada pelo Drácker */}
                                    {!isUser && rouletteBundle && (
                                        <ChatRoulettePreview
                                            rouletteBundle={rouletteBundle}
                                            classes={classes || []}
                                            defaultClassId={defaultRouletteClassId}
                                            hasExistingRouletteTab={Boolean(existingRouletteTab?.questions?.length)}
                                            isSynced={Boolean(syncedRouletteMsgKeys[messageKey])}
                                            onSaveRoulette={(bundle, opts) =>
                                                handleSyncRouletteToTab(bundle, { ...opts, messageKey })
                                            }
                                        />
                                    )}

                                    {/* Botões de Ação Direta na Plataforma sugeridos pelo Drácker */}
                                    {!isUser && platformActions.length > 0 && (
                                        <div className="mt-3 pt-3 border-t border-brown-100 flex flex-wrap gap-2">
                                            {platformActions.map((act, aIdx) => (
                                                <button
                                                    key={`${act.id}-${aIdx}`}
                                                    type="button"
                                                    onClick={() => handleExecutePlatformAction(act)}
                                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white shadow-sm hover:shadow-md transition-all active:scale-95 cursor-pointer"
                                                    title={act.suggestedTopic ? `Abrir ${act.toolName} com tema "${act.suggestedTopic}"` : `Abrir ${act.toolName}`}
                                                >
                                                    <Sparkles className="w-3.5 h-3.5 text-amber-200 shrink-0" />
                                                    <span>{act.label}</span>
                                                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-90" />
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}

                {/* Rascunho ao vivo da fala do usuário direto no chat */}
                {liveDraftUser && (
                    <div className="flex w-full items-start gap-2.5 sm:gap-3 justify-end">
                        <div className="w-full sm:max-w-[96%] relative px-4 sm:px-6 py-3 rounded-3xl rounded-tr-md text-[15px] sm:text-[16px] leading-relaxed bg-gradient-to-br from-[#6b4733]/85 to-[#4c3224]/85 text-amber-50 italic shadow-md">
                            <span className="block text-[10px] font-black uppercase tracking-wider text-amber-200 mb-1">
                                🎙️ Ouvindo você...
                            </span>
                            {liveDraftUser}
                        </div>
                    </div>
                )}

                {/* Rascunho ao vivo da resposta falada do Drácker direto no chat */}
                {liveDraftModel && (
                    <div className="flex w-full items-start gap-2.5 sm:gap-3 justify-start">
                        <div className="flex-shrink-0 mt-1 w-9 h-9 sm:w-11 sm:h-11 md:w-12 md:h-12 rounded-2xl bg-gradient-to-tr from-amber-200 to-amber-50 p-1.5 border-2 border-emerald-400 shadow-md animate-pulse">
                            <img src="/dracker_character.png" alt="Drácker" className="w-full h-full object-contain" />
                        </div>
                        <div className="w-full sm:max-w-[96%] relative px-4 sm:px-6 py-3.5 rounded-3xl rounded-tl-md text-[15px] sm:text-[16px] leading-relaxed bg-white/95 text-brown-950 border-2 border-emerald-300 shadow-md">
                            <span className="block text-[10px] font-black uppercase tracking-wider text-emerald-700 mb-1">
                                🔊 Drácker respondendo ao vivo...
                            </span>
                            {latexToReadableText(liveDraftModel)}
                        </div>
                    </div>
                )}

                {/* Typing Indicator */}
                {isTyping && (
                    <div className="flex w-full justify-start items-center gap-3.5 mt-2">
                        <div className="flex-shrink-0 w-11 h-11 sm:w-13 sm:h-13 rounded-2xl bg-amber-100 p-1.5 border-2 border-white shadow-md">
                            <img src="/dracker_character.png" alt="Drácker" className="w-full h-full object-contain animate-bounce" />
                        </div>
                        <div className="bg-white/95 border-2 border-brown-200 px-6 py-4 rounded-[2rem] rounded-tl-md shadow-md flex items-center gap-2">
                            <span className="w-3 h-3 bg-amber-500 rounded-full animate-bounce"></span>
                            <span className="w-3 h-3 bg-amber-500 rounded-full animate-bounce" style={{ animationDelay: '0.15s' }}></span>
                            <span className="w-3 h-3 bg-amber-500 rounded-full animate-bounce" style={{ animationDelay: '0.3s' }}></span>
                        </div>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Input Area Fixo colado na parte inferior com plano externo transparente */}
            <div className="sticky bottom-0 px-2 pb-2 sm:px-5 sm:pb-3 md:px-8 pt-2 z-20 shrink-0 bg-white/90 backdrop-blur-md border-t border-brown-200/60 shadow-[0_-8px_20px_rgba(76,50,36,0.06)]">

                {/* Mini-painel flutuante de escolha rápida para Gerar Perguntas da Roleta */}
                {showRouletteMenu && !isGeneratingRoulette && messages.length >= 2 && (
                    <div className="max-w-6xl mx-auto mb-2 px-3 py-2.5 rounded-2xl bg-gradient-to-r from-orange-50 via-amber-50 to-rose-50 border border-orange-200 shadow-sm flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-black text-orange-950 flex items-center gap-1.5">
                                <Dices className="w-3.5 h-3.5 text-orange-600" />
                                Gerar Roleta da conversa:
                            </span>
                            <div className="inline-flex items-center gap-1 bg-white/90 p-0.5 rounded-xl border border-orange-200">
                                {ROULETTE_COUNT_OPTIONS.map((cnt) => (
                                    <button
                                        key={cnt}
                                        type="button"
                                        onClick={() => setRouletteMenuCount(cnt)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                                            rouletteMenuCount === cnt
                                                ? 'bg-orange-600 text-white shadow-2xs'
                                                : 'text-orange-900 hover:bg-orange-50'
                                        }`}
                                    >
                                        {cnt} P
                                    </button>
                                ))}
                            </div>
                            <div className="inline-flex items-center gap-1 bg-white/90 p-0.5 rounded-xl border border-orange-200">
                                {[
                                    { id: 'oral', label: 'Oral' },
                                    { id: 'multiple_choice', label: 'Com A–D' },
                                ].map((fmt) => (
                                    <button
                                        key={fmt.id}
                                        type="button"
                                        onClick={() => setRouletteMenuFormat(fmt.id)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                                            rouletteMenuFormat === fmt.id
                                                ? 'bg-rose-600 text-white shadow-2xs'
                                                : 'text-brown-800 hover:bg-rose-50'
                                        }`}
                                    >
                                        {fmt.label}
                                    </button>
                                ))}
                            </div>
                            <div className="inline-flex items-center gap-1 bg-white/90 p-0.5 rounded-xl border border-orange-200">
                                {ROULETTE_DIFFICULTY_PRESETS.map((preset) => (
                                    <button
                                        key={preset.id}
                                        type="button"
                                        onClick={() => setRouletteMenuPreset(preset.id)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                                            rouletteMenuPreset === preset.id
                                                ? 'bg-amber-600 text-white shadow-2xs'
                                                : 'text-brown-800 hover:bg-amber-50'
                                        }`}
                                        title={preset.desc}
                                    >
                                        {preset.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() =>
                                    handleGenerateRouletteFromChat(
                                        rouletteMenuCount,
                                        rouletteMenuPreset,
                                        rouletteMenuFormat
                                    )
                                }
                                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 text-white text-xs font-black transition-all cursor-pointer active:scale-95 shadow-xs"
                            >
                                🎲 Criar Roleta ({rouletteMenuCount} perguntas)
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowRouletteMenu(false)}
                                className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-stone-100 text-brown-700 border border-brown-200 text-xs font-bold cursor-pointer"
                            >
                                Fechar
                            </button>
                        </div>
                    </div>
                )}

                {/* Mini-painel flutuante de escolha rápida para Gerar Quiz da Conversa */}
                {showQuizMenu && !isGeneratingQuiz && messages.length >= 2 && (
                    <div className="max-w-6xl mx-auto mb-2 px-3 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-50 via-teal-50 to-indigo-50 border border-teal-200 shadow-sm flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-black text-teal-950 flex items-center gap-1.5">
                                <BrainCircuit className="w-3.5 h-3.5 text-teal-600" />
                                Gerar Quiz da conversa:
                            </span>
                            <div className="inline-flex items-center gap-1 bg-white/90 p-0.5 rounded-xl border border-teal-200">
                                {QUIZ_COUNT_OPTIONS.map((cnt) => (
                                    <button
                                        key={cnt}
                                        type="button"
                                        onClick={() => setQuizMenuCount(cnt)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                                            quizMenuCount === cnt
                                                ? 'bg-teal-600 text-white shadow-2xs'
                                                : 'text-teal-900 hover:bg-teal-50'
                                        }`}
                                    >
                                        {cnt} Q
                                    </button>
                                ))}
                            </div>
                            <div className="inline-flex items-center gap-1 bg-white/90 p-0.5 rounded-xl border border-teal-200">
                                {QUIZ_DIFFICULTY_PRESETS.map((preset) => (
                                    <button
                                        key={preset.id}
                                        type="button"
                                        onClick={() => setQuizMenuPreset(preset.id)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                                            quizMenuPreset === preset.id
                                                ? 'bg-indigo-600 text-white shadow-2xs'
                                                : 'text-brown-800 hover:bg-indigo-50'
                                        }`}
                                        title={preset.desc}
                                    >
                                        {preset.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => handleGenerateQuizFromChat(quizMenuCount, quizMenuPreset)}
                                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white text-xs font-black transition-all cursor-pointer active:scale-95 shadow-xs"
                            >
                                ✨ Criar Quiz ({quizMenuCount} questões)
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowQuizMenu(false)}
                                className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-stone-100 text-brown-700 border border-brown-200 text-xs font-bold cursor-pointer"
                            >
                                Fechar
                            </button>
                        </div>
                    </div>
                )}

                {/* Mini-painel flutuante de escolha rápida para Gerar Cards da Conversa (fora do overflow-x-auto) */}
                {showCardsMenu && !isGeneratingCards && messages.length >= 2 && (
                    <div className="max-w-6xl mx-auto mb-2 px-3 py-2 rounded-2xl bg-gradient-to-r from-indigo-50 via-purple-50 to-amber-50 border border-indigo-200 shadow-sm flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-indigo-600" />
                            Transformar nossa conversa em Cards Colecionáveis:
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => handleGenerateCardsFromChat(1)}
                                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition-all cursor-pointer active:scale-95 shadow-xs"
                            >
                                ✨ 1 Card Completo
                            </button>
                            <button
                                type="button"
                                onClick={() => handleGenerateCardsFromChat(4)}
                                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-700 hover:to-fuchsia-700 text-white text-xs font-black transition-all cursor-pointer active:scale-95 shadow-xs"
                            >
                                🃏 Baralho com 4 Cards (1 Folha A4)
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowCardsMenu(false)}
                                className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-stone-100 text-brown-700 border border-brown-200 text-xs font-bold cursor-pointer"
                            >
                                Fechar
                            </button>
                        </div>
                    </div>
                )}
                
                {/* Barra de Ações Discreta Acima do Text Field */}
                <div className="max-w-6xl mx-auto flex flex-nowrap items-center gap-1.5 mb-1.5 px-0.5 overflow-x-auto no-scrollbar">
                    {/* Controles de Modo e Ação Inteligente */}
                    <div className="flex flex-nowrap items-center gap-1.5 shrink-0">
                        {/* Seletor Segmentado Clean e Moderno */}
                        <div className="inline-flex max-w-full items-center overflow-x-auto no-scrollbar p-1 rounded-2xl bg-stone-100/90 border border-stone-200/80 shadow-inner">
                            <button
                                type="button"
                                onClick={() => {
                                    setPedagogicMode('story_only');
                                    toast('Modo Ativo: Só História Infantil');
                                }}
                                className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                    pedagogicMode === 'story_only'
                                        ? 'bg-white text-amber-900 shadow-xs border border-amber-200/60'
                                        : 'text-stone-600 hover:text-stone-900 hover:bg-white/50'
                                }`}
                                title="Crie uma história para qualquer disciplina, inclusive Matemática"
                            >
                                <BookOpen className="w-3.5 h-3.5 text-amber-700" />
                                <span>Só História</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setPedagogicMode('recipe_only');
                                    toast('Modo Ativo: Só Metodologia da Aula');
                                }}
                                className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                    pedagogicMode === 'recipe_only'
                                        ? 'bg-white text-amber-900 shadow-xs border border-amber-200/60'
                                        : 'text-stone-600 hover:text-stone-900 hover:bg-white/50'
                                }`}
                                title="Planejamento prático docente, sem narrativa longa"
                            >
                                <ClipboardList className="w-3.5 h-3.5 text-amber-700" />
                                <span>Só Metodologia</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setPedagogicMode('story_and_recipe');
                                    toast('Modo Ativo: História + Metodologia Completa');
                                }}
                                className={`flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                    pedagogicMode === 'story_and_recipe'
                                        ? 'bg-white text-amber-900 shadow-xs border border-amber-200/60'
                                        : 'text-stone-600 hover:text-stone-900 hover:bg-white/50'
                                }`}
                                title="Uma história conectada a uma proposta de aula"
                            >
                                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                                <span>História + Metodologia</span>
                            </button>
                        </div>

                        {/* Botão de Ação Direta Inteligente */}
                        <button
                            type="button"
                            onClick={handleGenerateStorybook}
                            disabled={isGeneratingBook || messages.length < 2}
                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl text-xs font-black transition-all cursor-pointer shadow-xs active:scale-95 ${
                                messages.length >= 2
                                    ? pedagogicMode === 'story_and_recipe'
                                        ? 'bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 text-white shadow-amber-600/20'
                                        : pedagogicMode === 'recipe_only'
                                            ? 'bg-amber-800 hover:bg-amber-900 text-white'
                                            : 'bg-amber-600 hover:bg-amber-700 text-white'
                                    : 'bg-stone-200/80 text-stone-400 opacity-60 cursor-not-allowed border border-stone-200'
                            }`}
                            title={
                                pedagogicMode === 'story_only'
                                    ? "Criar Livro Infantil com 10 páginas ilustradas"
                                    : pedagogicMode === 'recipe_only'
                                        ? "Criar Guia de Aula com 10 passos práticos"
                                        : "Criar Livro Mestre Completo com 20 páginas (10 de história + 10 de metodologia)"
                            }
                        >
                            {isGeneratingBook ? (
                                <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>
                                        {pedagogicMode === 'story_only' && 'Criando Livro...'}
                                        {pedagogicMode === 'recipe_only' && 'Criando Guia...'}
                                        {pedagogicMode === 'story_and_recipe' && 'Criando 20 Páginas...'}
                                    </span>
                                </>
                            ) : (
                                <>
                                    {pedagogicMode === 'story_only' && (
                                        <>
                                            <BookOpen className="w-3.5 h-3.5" />
                                            <span>Gerar Livro (10 págs)</span>
                                        </>
                                    )}
                                    {pedagogicMode === 'recipe_only' && (
                                        <>
                                            <ClipboardList className="w-3.5 h-3.5" />
                                            <span>Gerar Guia (10 págs)</span>
                                        </>
                                    )}
                                    {pedagogicMode === 'story_and_recipe' && (
                                        <>
                                            <Sparkles className="w-3.5 h-3.5" />
                                            <span>Gerar Completo (20 págs)</span>
                                        </>
                                    )}
                                </>
                            )}
                        </button>
                        {existingStorybook && (
                            <button
                                type="button"
                                onClick={() => selectActivityTab(existingStorybook.id)}
                                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl text-xs font-black text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer shrink-0"
                                title={`Abrir o storybook: ${existingStorybook.title || 'Livro do Drácker'}`}
                            >
                                <BookOpen className="w-3.5 h-3.5" />
                                <span>Abrir Storybook</span>
                            </button>
                        )}

                        {/* Botão Rápido: Transformar Conversa em Quiz (5 a 20 questões) */}
                        <button
                            type="button"
                            onClick={() => {
                                setShowCardsMenu(false);
                                setShowRouletteMenu(false);
                                setShowQuizMenu((v) => !v);
                            }}
                            disabled={isGeneratingQuiz || messages.length < 2}
                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl text-xs font-black transition-all cursor-pointer shadow-xs active:scale-95 shrink-0 ${
                                messages.length >= 2
                                    ? 'bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-700 hover:to-emerald-700 text-white shadow-teal-600/20'
                                    : 'bg-stone-200/80 text-stone-400 opacity-60 cursor-not-allowed border border-stone-200'
                            }`}
                            title="Transformar a conversa atual em um Quiz pedagógico (5 a 20 questões)"
                        >
                            {isGeneratingQuiz ? (
                                <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Criando Quiz...</span>
                                </>
                            ) : (
                                <>
                                    <BrainCircuit className="w-3.5 h-3.5" />
                                    <span>Gerar Quiz</span>
                                    <ChevronDown className={`w-3 h-3 opacity-85 transition-transform ${showQuizMenu ? 'rotate-180' : ''}`} />
                                </>
                            )}
                        </button>

                        {existingQuizTab && (existingQuizTab.quizData?.questions?.length || 0) > 0 && (
                            <button
                                type="button"
                                onClick={() => selectActivityTab(existingQuizTab.id)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-black text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 transition-colors cursor-pointer shrink-0"
                                title={`Abrir Quiz no Estúdio: ${existingQuizTab.title || 'Quiz'}`}
                            >
                                <BrainCircuit className="w-3.5 h-3.5" />
                                <span>Abrir Quiz ({existingQuizTab.quizData.questions.length})</span>
                            </button>
                        )}

                        {/* Botão Rápido: Transformar Conversa em Perguntas da Roleta (10 a 20 perguntas) */}
                        <button
                            type="button"
                            onClick={() => {
                                setShowCardsMenu(false);
                                setShowQuizMenu(false);
                                setShowRouletteMenu((v) => !v);
                            }}
                            disabled={isGeneratingRoulette || messages.length < 2}
                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl text-xs font-black transition-all cursor-pointer shadow-xs active:scale-95 shrink-0 ${
                                messages.length >= 2
                                    ? 'bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 text-white shadow-orange-500/20'
                                    : 'bg-stone-200/80 text-stone-400 opacity-60 cursor-not-allowed border border-stone-200'
                            }`}
                            title="Transformar a conversa atual em perguntas graduadas para a Roleta Pedagógica (10 a 20 perguntas)"
                        >
                            {isGeneratingRoulette ? (
                                <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Criando Roleta...</span>
                                </>
                            ) : (
                                <>
                                    <Dices className="w-3.5 h-3.5" />
                                    <span>Gerar Roleta</span>
                                    <ChevronDown className={`w-3 h-3 opacity-85 transition-transform ${showRouletteMenu ? 'rotate-180' : ''}`} />
                                </>
                            )}
                        </button>

                        {existingRouletteTab && (existingRouletteTab.questions?.length || 0) > 0 && (
                            <button
                                type="button"
                                onClick={() => selectActivityTab(existingRouletteTab.id)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-black text-orange-800 bg-orange-50 hover:bg-orange-100 border border-orange-200 transition-colors cursor-pointer shrink-0"
                                title={`Abrir Roleta Pedagógica: ${existingRouletteTab.title || 'Roleta'}`}
                            >
                                <Dices className="w-3.5 h-3.5" />
                                <span>Abrir Roleta ({existingRouletteTab.questions.length})</span>
                            </button>
                        )}

                        {/* Botão Rápido: Transformar Conversa em Trading Cards (1 Card ou Baralho 4 Cards) */}
                        <button
                            type="button"
                            onClick={() => {
                                setShowQuizMenu(false);
                                setShowRouletteMenu(false);
                                setShowCardsMenu((v) => !v);
                            }}
                            disabled={isGeneratingCards || messages.length < 2}
                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl text-xs font-black transition-all cursor-pointer shadow-xs active:scale-95 shrink-0 ${
                                messages.length >= 2
                                    ? 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white shadow-indigo-600/20'
                                    : 'bg-stone-200/80 text-stone-400 opacity-60 cursor-not-allowed border border-stone-200'
                            }`}
                            title="Transformar a conversa atual em 1 Card ou Baralho (4 cards) para o Criador de Cards"
                        >
                            {isGeneratingCards ? (
                                <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Criando Cards...</span>
                                </>
                            ) : (
                                <>
                                    <Layers className="w-3.5 h-3.5" />
                                    <span>Gerar Cards</span>
                                    <ChevronDown className={`w-3 h-3 opacity-85 transition-transform ${showCardsMenu ? 'rotate-180' : ''}`} />
                                </>
                            )}
                        </button>

                        {existingTradingCardsTab && (existingTradingCardsTab.tradingCardData?.cards?.length || 0) > 0 && (
                            <button
                                type="button"
                                onClick={() => selectActivityTab(existingTradingCardsTab.id)}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl text-xs font-black text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition-colors cursor-pointer shrink-0"
                                title={`Abrir coleção no Criador de Cards: ${existingTradingCardsTab.title || 'Cards'}`}
                            >
                                <Layers className="w-3.5 h-3.5" />
                                <span>Abrir Cards ({existingTradingCardsTab.tradingCardData.cards.length})</span>
                            </button>
                        )}
                    </div>

                    {/* Atalhos Rápidos da Turma Discretos */}
                    <div className="hidden sm:flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={handleOpenRadio}
                            className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/70 hover:bg-white border border-pink-200/70 text-pink-700 transition-all text-xs font-medium shadow-2xs hover:shadow-xs active:scale-95 cursor-pointer"
                        >
                            <Music className="w-3 h-3 text-pink-500" />
                            Rádio Drácker
                        </button>

                        <button
                            type="button"
                            onClick={handleOpenVideoGallery}
                            className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/70 hover:bg-white border border-indigo-200/70 text-indigo-700 transition-all text-xs font-medium shadow-2xs hover:shadow-xs active:scale-95 cursor-pointer"
                        >
                            <Play className="w-3 h-3 text-indigo-500" />
                            Vídeos
                        </button>
                    </div>
                </div>

                {!apiKey && (
                    <div className="text-xs text-amber-900 mb-1 font-bold text-center bg-amber-100/90 py-1 px-4 rounded-xl border border-amber-300 max-w-6xl mx-auto shadow-2xs">
                        ⚠️ Insira sua Chave de API no botão superior para conversar com o Drácker.
                    </div>
                )}

                {/* Barra Inline de Voz ao Vivo com o Drácker (diretamente dentro do chat, sem janela lateral) */}
                {(isLiveVoiceActive || isConnectingLive || liveVoiceMode === 'turn') && (
                    <div className="max-w-6xl mx-auto mb-2 px-3 py-2 rounded-2xl bg-gradient-to-r from-indigo-50 via-purple-50 to-amber-50 border border-indigo-200/80 shadow-xs flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                isLiveVoiceActive || isTurnRecording
                                    ? isDrackerSpeaking ? 'bg-indigo-500 animate-ping' : 'bg-emerald-500 animate-pulse'
                                    : 'bg-amber-500'
                            }`} />
                            <span className="text-xs font-black text-indigo-950 truncate">
                                {isConnectingLive
                                    ? 'Conectando voz ao vivo com o Drácker...'
                                    : liveVoiceMode === 'turn'
                                        ? isTurnRecording
                                            ? 'Ouvindo sua pergunta...'
                                            : isDrackerSpeaking
                                                ? 'Drácker respondendo...'
                                                : 'Modo Voz por Turno no Chat'
                                        : isDrackerSpeaking
                                            ? 'Drácker falando ao vivo...'
                                            : isLiveMuted
                                                ? 'Microfone mutado'
                                                : 'Drácker ao vivo • Pode perguntar!'}
                            </span>

                            {/* Barras animadas de voz */}
                            {(isLiveVoiceActive || isTurnRecording || isDrackerSpeaking) && (
                                <div className="hidden sm:flex items-center gap-1 h-5 px-1">
                                    {[0.4, 0.75, 1, 0.85, 0.55].map((weight, i) => {
                                        const amp = isDrackerSpeaking
                                            ? 0.6 + ((i % 3) * 0.15)
                                            : isTurnRecording
                                                ? 0.7
                                                : Math.max(0.18, liveAudioLevel * weight);
                                        return (
                                            <span
                                                key={i}
                                                className={`w-1 rounded-full transition-all duration-100 ${
                                                    isDrackerSpeaking ? 'bg-indigo-600 animate-pulse' : 'bg-emerald-600'
                                                }`}
                                                style={{ height: `${Math.round(Math.min(18, Math.max(4, amp * 18)))}px` }}
                                            />
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                            <select
                                value={liveVoiceName}
                                disabled={isLiveVoiceActive || isConnectingLive}
                                onChange={(e) => setLiveVoiceName(e.target.value)}
                                className="text-[11px] font-bold bg-white border border-indigo-200 rounded-lg px-2 py-1 text-indigo-950 disabled:opacity-60"
                                title="Voz do Drácker"
                            >
                                {DRACKER_VOICE_OPTIONS.map((v) => (
                                    <option key={v.value} value={v.value}>{v.label}</option>
                                ))}
                            </select>

                            {liveVoiceMode === 'turn' ? (
                                isTurnRecording ? (
                                    <button
                                        type="button"
                                        onClick={stopTurnVoiceCapture}
                                        className="px-3 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer animate-pulse"
                                    >
                                        <Square className="w-3 h-3 fill-current" />
                                        <span>Enviar Fala</span>
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={startTurnVoiceCapture}
                                        disabled={isTyping}
                                        className="px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                    >
                                        <Mic className="w-3.5 h-3.5" />
                                        <span>Falar Pergunta</span>
                                    </button>
                                )
                            ) : (
                                isLiveVoiceActive && (
                                    <button
                                        type="button"
                                        onClick={handleToggleLiveMute}
                                        className={`p-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                                            isLiveMuted
                                                ? 'bg-amber-100 border-amber-300 text-amber-800'
                                                : 'bg-white hover:bg-slate-100 border-indigo-200 text-indigo-800'
                                        }`}
                                        title={isLiveMuted ? 'Ativar microfone' : 'Mutar microfone'}
                                    >
                                        {isLiveMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                                    </button>
                                )
                            )}

                            {isDrackerSpeaking && (
                                <button
                                    type="button"
                                    onClick={handleInterruptDrackerVoice}
                                    className="p-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 cursor-pointer"
                                    title="Silenciar fala atual do Drácker"
                                >
                                    <VolumeX className="w-3.5 h-3.5" />
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() => {
                                    stopLiveVoice();
                                    setLiveVoiceMode('live');
                                }}
                                className="px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
                                title="Encerrar modo voz"
                            >
                                <PhoneOff className="w-3.5 h-3.5" />
                                <span>Encerrar</span>
                            </button>
                        </div>
                    </div>
                )}

                {/* Text Field com Plano de Fundo Branco, Fixo e Colado na Base */}
                <div className="relative max-w-6xl mx-auto rounded-2xl bg-white p-1.5 shadow-md border-2 border-brown-200/90 hover:border-amber-400 focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 transition-all">
                    <div className="flex items-end gap-2.5 px-2.5 py-0.5">
                        <textarea
                            className="flex-1 max-h-32 min-h-[46px] py-1.5 outline-none resize-none bg-white text-brown-950 placeholder-brown-400 font-medium text-sm sm:text-base custom-scrollbar leading-relaxed"
                            placeholder="Peça uma história, plano de aula, card colecionável (ex: 'cria um card sobre Frações') ou tire dúvidas..."
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSend();
                                }
                            }}
                            disabled={isTyping || !apiKey}
                        />
                        <button
                            type="button"
                            onClick={handleToggleLiveVoice}
                            disabled={isConnectingLive || !apiKey}
                            className={`p-2.5 mb-0.5 rounded-xl shadow-xs transition-all active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer shrink-0 ${
                                isLiveVoiceActive || isTurnRecording
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white animate-pulse'
                                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                            }`}
                            title={isLiveVoiceActive ? 'Encerrar conversa de voz ao vivo' : 'Conversar por voz ao vivo com o Drácker neste chat'}
                        >
                            {isConnectingLive ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                            ) : isLiveVoiceActive ? (
                                <Radio className="w-4 h-4" />
                            ) : (
                                <Mic className="w-4 h-4" />
                            )}
                        </button>
                        <button
                            onClick={handleSend}
                            disabled={isTyping || !input.trim() || !apiKey}
                            className="p-2.5 mb-0.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition-all active:scale-95 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer shrink-0"
                            title="Enviar mensagem (Enter)"
                        >
                            {isTyping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4 ml-0.5" />}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ChatDracker;
