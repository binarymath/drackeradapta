import { useState } from 'react';
import { generateMusicActivity } from '../core/usecases/generateMusicActivity';
import { generateQuizActivity } from '../core/usecases/generateQuizActivity';
import { generateDrackerActivity } from '../core/usecases/generateDrackerActivity';
import { generateCrossword } from '../utils/crosswordGenerator';

import { useActivity } from '../contexts/ActivityContext';
import { useGemini } from '../contexts/GeminiContext';
import { useAudio } from '../contexts/AudioContext';
import { shuffleInPlace } from '../utils/array';
import { toast } from '../components/ui/Toast';
import { saveToMusicLibrary } from '../utils/musicStorage';

export const useActivityActions = () => {
    const {
        topic,
        lessonDetails,
        classes,
        selectedClassId,
        difficulty,
        activityType,
        setActivityType,
        addActivityTab,
        setTabs,
        activeTabId,
        isEditing,
        setIsEditing,
    } = useActivity();

    const {
        apiKey,
        geminiService,
        selectedModel,
        setShowSettings,
        setSystemStatus,
    } = useGemini();

    const { generateAudio } = useAudio();

    // Loading & Error States
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');

    // Quiz config
    const [questionCount, setQuestionCountRaw] = useState(10);
    const setQuestionCount = (v) => setQuestionCountRaw(Math.min(20, Math.max(5, Number(v) || 10)));
    const [difficultyDist, setDifficultyDist] = useState({ easy: 40, medium: 40, hard: 20 });

    // Editor States
    const [showQuizEditor, setShowQuizEditor] = useState(false);
    const [quizEditorData, setQuizEditorData] = useState(null);



    const [showMusicEditor, setShowMusicEditor] = useState(false);
    const [musicEditorData, setMusicEditorData] = useState(null);

    const [showConnectDotsEditor, setShowConnectDotsEditor] = useState(false);
    const [connectDotsEditorData, setConnectDotsEditorData] = useState(null);

    const [showCrosswordEditor, setShowCrosswordEditor] = useState(false);
    const [crosswordEditorData, setCrosswordEditorData] = useState(null);

    const [showDominoEditor, setShowDominoEditor] = useState(false);
    const [dominoEditorData, setDominoEditorData] = useState(null);

    // Wordsearch states
    const [wordsearchTrigger, setWordsearchTrigger] = useState(0);
    const [wordsearchEditData, setWordsearchEditData] = useState(null);

    const startWordsearchWizard = (options = {}) => {
        const editingData = options.editingData || null;
        const isEditMode = Boolean(editingData);

        setIsEditing(isEditMode);
        setWordsearchEditData(editingData);
        setActivityType('wordsearch');
        setWordsearchTrigger(prev => prev + 1);
    };

    const handleGenerate = async () => {
        if (!apiKey) {
            setError('Por favor, insira sua chave API nas configurações.');
            setShowSettings(true);
            return;
        }

        if (!topic && activityType !== 'image_ai' && activityType !== 'video_gallery' && activityType !== 'hangman') {
            setError('Por favor, digite um tema para a atividade.');
            return;
        }

        if (activityType === 'wordsearch') {
            startWordsearchWizard();
            return;
        }

        if (activityType === 'crossword') {
            setCrosswordEditorData({ words: [], topic: topic });
            setShowCrosswordEditor(true);
            return;
        }

        if (activityType === 'domino') {
            setDominoEditorData({ pairs: [], topic: topic, lessonDetails: lessonDetails, isCircular: false });
            setShowDominoEditor(true);
            return;
        }

        if (activityType === 'video_gallery') {
            addActivityTab({
                title: "Galeria Drácker",
                type: 'video_gallery',
                content: 'Galeria de Vídeos',
                data: {}
            });
            return;
        }

        if (activityType === 'hangman') {
            addActivityTab({
                title: topic ? `Forca: ${topic}` : "Jogo da Forca",
                type: 'hangman',
                content: 'Jogo da Forca',
                data: {}
            });
            return;
        }

        if (activityType === 'number_line') {
            addActivityTab({
                title: topic ? `Reta: ${topic}` : "Reta Numérica",
                type: 'number_line',
                content: 'Estúdio da Reta Numérica'
            });
            return;
        }

        if (activityType === 'fractions') {
            addActivityTab({
                title: topic ? `Frações: ${topic}` : "Estúdio de Frações",
                type: 'fractions',
                content: 'Estúdio de Frações'
            });
            return;
        }

        if (activityType === 'trading_card' || activityType === 'trading_cards') {
            addActivityTab({
                title: topic ? `Card: ${topic}` : "Card Colecionável",
                type: 'trading_cards',
                content: 'Criador de Cards Colecionáveis Didáticos'
            });
            return;
        }

        if (activityType === 'simplify') {
            setMusicEditorData({ verses: [], topic: topic });
            setShowMusicEditor(true);
            return;
        }

        if (activityType === 'connect_dots') {
            setConnectDotsEditorData({ pairs: [], topic: topic });
            setShowConnectDotsEditor(true);
            return;
        }

        setIsLoading(true);
        setError('');
        setSystemStatus(null);
        setIsEditing(false);

        try {
            if (activityType === 'quiz') {
                setSystemStatus('Criando questões pedagógicas do Quiz com Inteligência Artificial...');
                const parsedQuiz = await generateQuizActivity({
                    topic,
                    lessonDetails,
                    difficulty,
                    model: selectedModel,
                    geminiService,
                    questionCount: questionCount || 10,
                    difficultyDist
                });

                let formattedOutput = `${parsedQuiz.intro_text || `Aqui está um quiz sobre ${topic || 'o conteúdo'}!`}\n\n`;
                let gabaritoOutput = `\n\n### Gabarito\n`;
                const letters = ['a', 'b', 'c', 'd', 'e'];

                parsedQuiz.questions.forEach((q, index) => {
                    const options = [q.correct_answer, ...(q.distractors || [])].slice(0, 5);
                    const optionsToDisplay = shuffleInPlace(options);
                    q.ordered_options = optionsToDisplay;

                    formattedOutput += `${index + 1}. ${q.statement}\n`;
                    optionsToDisplay.forEach((opt, idx) => {
                        formattedOutput += `${letters[idx]}) ${opt}\n`;
                        if (opt === q.correct_answer) {
                            gabaritoOutput += `${index + 1}. ${letters[idx]}) ${opt}\n`;
                        }
                    });
                    formattedOutput += `\n`;
                });

                const text = formattedOutput + gabaritoOutput;

                addActivityTab({
                    title: topic ? `Quiz: ${topic}` : "Quiz",
                    type: 'quiz',
                    content: text,
                    quizData: parsedQuiz
                });
                generateAudio(text);
                setIsLoading(false);
                return;
            }

            if (activityType === 'rpg') {
                addActivityTab({
                    title: topic || "Drácker RPG",
                    type: 'rpg',
                    content: "Aventura do Drácker"
                });
                setIsLoading(false);
                return;
            }

            if (activityType === 'summary') {
                const parsedData = await generateDrackerActivity({
                    topic,
                    lessonDetails,
                    difficulty,
                    model: selectedModel,
                    geminiService
                });
                addActivityTab({
                    title: topic || "Resumo",
                    type: 'summary',
                    content: JSON.stringify(parsedData),
                    data: parsedData
                });
                setIsLoading(false);
                return;
            }

            if (activityType === 'memory') {
                addActivityTab({
                    title: topic || "Jogo da Memória",
                    type: 'memory',
                    content: 'Jogo da Memória',
                    data: { openModal: true, topic, lessonDetails }
                });
                setIsLoading(false);
                return;
            }


            if (activityType === 'roulette') {
                if (!selectedClassId) {
                    setError('Para gerar a roleta, selecione uma Turma na barra lateral.');
                    setIsLoading(false);
                    return;
                }
                const selectedClass = classes.find(c => c.id === selectedClassId);
                if (!selectedClass || selectedClass.students.length === 0) {
                    setError('A turma selecionada não possui alunos.');
                    setIsLoading(false);
                    return;
                }
                
                // Pegar apenas os nomes dos alunos que estão ativos na turma
                const activeStudents = selectedClass.students.filter(s => s.status === 'active');
                if (activeStudents.length === 0) {
                    setError('Todos os alunos desta turma já foram sorteados ou estão ausentes. Vá em "Gerenciar Turmas" e reative-os.');
                    setIsLoading(false);
                    return;
                }
                
                const activeNames = activeStudents.map(s => s.name).join('\n');
                
                const levelLabel = typeof difficulty === 'string' && difficulty.length > 10
                    ? difficulty
                    : (difficulty?.includes('Médio') || difficulty === 'hard') ? 'Avançado' : (difficulty?.includes('Infantil') || difficulty === 'easy') ? 'Fácil' : 'Média';
                
                // Gera perguntas apenas para os alunos ativos
                const generatedQuestions = await geminiService.generateRouletteQuestions(
                    topic,
                    activeNames,
                    lessonDetails,
                    levelLabel,
                    { model: selectedModel }
                );
                
                addActivityTab({
                    title: topic ? `Roleta: ${topic}` : "Roleta",
                    type: 'roulette',
                    content: `Roleta sobre ${topic}`,
                    classId: selectedClassId, // Save classId to the tab so RouletteActivity knows which class it is modifying
                    classData: selectedClass, // Save full class data directly on the tab
                    questions: generatedQuestions, // The new questions for this session
                    topic: topic // Store topic to use in history
                });
                
                generateAudio(`Sessão da roleta sobre ${topic} gerada com sucesso.`);
                setIsLoading(false);
                return;
            }





            const context = `Contexto/Detalhes: ${lessonDetails || 'Nenhum detalhe adicional.'}`;

            let prompt = `${topic}. ${context}`;

            let text = await geminiService.generateText(prompt, {
                model: selectedModel,
                taskType: 'general',
                useDecisionRouter: true,
                maxOutputTokens: 4000,
                temperature: 0.7
            });

            if (!text || !text.trim()) {
                throw new Error('A API retornou uma resposta vazia.');
            }

            addActivityTab({
                title: topic || "Atividade",
                type: activityType,
                content: text,
            });
            generateAudio(text);

        } catch (err) {
            console.error(err);
            setError(`Erro ao gerar: ${err.message}`);
        } finally {
            setIsLoading(false);
            setSystemStatus(null);
        }
    };

    // --- Confirm Handlers ---

    const handleQuizConfirm = (editedData) => {
        let text = '';
        const topicTitle = topic;

        try {
            let formattedOutput = `${editedData.intro_text || `Aqui está um quiz sobre ${topicTitle}!`}\n\n`;
            let gabaritoOutput = `\n\n### Gabarito\n`;
            const letters = ['a', 'b', 'c', 'd', 'e'];

            editedData.questions.forEach((q, index) => {
                let optionsToDisplay;
                if (q.ordered_options && q.ordered_options.length > 0) {
                    optionsToDisplay = q.ordered_options.slice(0, 5);
                } else {
                    const options = [q.correct_answer, ...(q.distractors || [])].slice(0, 5);
                    optionsToDisplay = shuffleInPlace(options);
                }

                formattedOutput += `${index + 1}. ${q.statement}\n`;
                optionsToDisplay.forEach((opt, idx) => {
                    formattedOutput += `${letters[idx]}) ${opt}\n`;
                    if (opt === q.correct_answer) {
                        gabaritoOutput += `${index + 1}. ${letters[idx]}) ${opt}\n`;
                    }
                });
                formattedOutput += `\n`;
            });

            text = formattedOutput + gabaritoOutput;

            if (activeTabId && isEditing) {
                setTabs(prev => prev.map(t => {
                    if (t.id === activeTabId) {
                        return { ...t, content: text, quizData: editedData, type: 'quiz' };
                    }
                    return t;
                }));
            } else {
                addActivityTab({
                    title: topic || "Quiz",
                    type: 'quiz',
                    content: text,
                    quizData: editedData
                });
            }
            generateAudio(text);
        } catch (e) {
            console.error("Error formatting quiz", e);
            setError("Erro ao formatar quiz editado.");
        }
        setShowQuizEditor(false);
    };

    const handleMusicConfirm = (editedData) => {
        try {
            const letters = ['a', 'b', 'c', 'd', 'e'];
            const songTitle = editedData.title || topic || "Música do Drácker";
            const normalizedQuestions = (editedData.questions || []).map((q, idx) => {
                const text = typeof q === 'string' ? q : (q.text || q.question || `Pergunta ${idx + 1}`);
                const correct = typeof q === 'object' ? (q.correctAnswer || q.correct_answer || q.answer || q.correct_option || '') : '';
                const distractors = typeof q === 'object' ? (q.distractors || q.incorrect_options || []) : [];
                const provided = typeof q === 'object' ? (q.options || q.ordered_options || []) : [];

                let options = [];
                if (provided && provided.length > 0) {
                    options = provided;
                } else {
                    const setArgs = [correct, ...distractors].filter(Boolean);
                    options = Array.from(new Set(setArgs));
                    for (let i = options.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [options[i], options[j]] = [options[j], options[i]];
                    }
                }
                return { text, correctAnswer: correct, distractors, options, ordered_options: options, difficulty: q.difficulty || '' };
            });

            let formattedOutput = `# 🎵 Música do Drácker: ${songTitle}\n\n`;
            formattedOutput += `## Lyrics\n${editedData.lyrics}\n\n`;
            if (editedData.style) formattedOutput += `## Style\n${editedData.style}\n\n`;
            if (editedData.synopsis) formattedOutput += `> *${editedData.synopsis}*\n\n`;
            formattedOutput += `\n---\n**📝 Perguntas de Interpretação:**\n\n`;

            normalizedQuestions.forEach((q, index) => {
                formattedOutput += `${index + 1}. ${q.text}\n`;
                if (q.options?.length) {
                    q.options.slice(0, 5).forEach((opt, optIdx) => {
                        formattedOutput += `   ${letters[optIdx] || String.fromCharCode(65 + optIdx)}) ${opt}\n`;
                    });
                }
                formattedOutput += `\n`;
            });

            const finalMusicData = {
                ...editedData,
                title: songTitle,
                questions: normalizedQuestions
            };

            saveToMusicLibrary({
                ...finalMusicData,
                content: formattedOutput
            });

            if (isEditing) {
                setTabs(prev => prev.map(t => {
                    if (t.id === activeTabId) {
                        return { ...t, title: songTitle, content: formattedOutput, musicData: finalMusicData };
                    }
                    return t;
                }));
            } else {
                addActivityTab({
                    title: songTitle,
                    type: 'simplify',
                    content: formattedOutput,
                    musicData: finalMusicData
                });
            }
            if (editedData.lyrics) {
                generateAudio(editedData.lyrics);
            }
            toast(`Canção "${songTitle}" salva com sucesso!`);
        } catch (e) {
            console.error("Error formatting music", e);
            setError("Erro ao formatar música.");
        }
        setShowMusicEditor(false);
    };

    const handleConnectDotsConfirm = (newData) => {
        const pairs = Array.isArray(newData) ? newData : (newData?.pairs || []);
        const chosenTopic = (!Array.isArray(newData) && newData?.topic) ? newData.topic : topic;
        if (isEditing && activeTabId) {
            setTabs(prev => prev.map(t => {
                if (t.id === activeTabId) {
                    return { ...t, data: pairs, title: chosenTopic ? `Ligar Pontos: ${chosenTopic}` : t.title };
                }
                return t;
            }));
        } else {
            addActivityTab({
                title: chosenTopic ? `Ligar Pontos: ${chosenTopic}` : "Ligar os Pontos",
                type: 'connect_dots',
                content: '',
                data: pairs
            });
        }
        setShowConnectDotsEditor(false);
        setConnectDotsEditorData(null);
    };

    const handleCrosswordConfirm = async (editedData) => {
        try {
            const layout = generateCrossword(editedData.words, 15);
            let finalData = null;

            if (layout.words.length === 0) {
                const layout2 = generateCrossword(editedData.words, 20);
                if (layout2.words.length === 0) {
                    toast("Não foi possível encaixar todas as palavras.");
                    return;
                }
                finalData = {
                    words: layout2.words.map((w, i) => ({ ...w, num: i + 1 })),
                    gridSize: 20,
                    fillBlanks: false
                };
            } else {
                finalData = {
                    words: layout.words.map((w, i) => ({ ...w, num: i + 1 })),
                    gridSize: 15,
                    fillBlanks: false
                };
            }

            addActivityTab({
                title: editedData.topic || topic || "Palavras Cruzadas",
                type: 'crossword',
                content: '',
                data: finalData
            });

            setShowCrosswordEditor(false);
            setCrosswordEditorData(null);

        } catch (e) {
            console.error("Erro ao gerar grid final:", e);
            toast("Erro ao criar layout: " + e.message);
        }
    };

    const handleDominoConfirm = (editedData) => {
        if (isEditing) {
            setTabs(prev => prev.map(t => {
                if (t.id === activeTabId) {
                    return { ...t, dominoData: editedData, title: editedData.topic || t.title };
                }
                return t;
            }));
        } else {
            addActivityTab({
                title: editedData.topic || topic || "Dominó",
                type: 'domino',
                content: '',
                dominoData: editedData
            });
        }
        setShowDominoEditor(false);
        setDominoEditorData(null);
    };

    // Setters for actions from outside
    const openEditQuiz = (data) => {
        setQuizEditorData(data);
        setShowQuizEditor(true);
    };



    const openEditMusic = (data) => {
        setIsEditing(true);
        setMusicEditorData(data);
        setShowMusicEditor(true);
    };

    const openEditConnectDots = (data) => {
        setIsEditing(true);
        setConnectDotsEditorData(data);
        setShowConnectDotsEditor(true);
    };

    const openEditDomino = (data) => {
        setDominoEditorData(data);
        setShowDominoEditor(true);
    };

    const openManualMusicEditor = () => {
        setIsEditing(false);
        setMusicEditorData({
            title: topic ? `Música do Drácker: ${topic}` : '',
            topic: topic || '',
            lessonDetails: lessonDetails || '',
            lyrics: '',
            questions: []
        });
        setShowMusicEditor(true);
    };

    // Move handleWordsearchComplete here or nearby logic? 
    // It's used by AppModals. I can expose it from here if I want.
    // For now I won't, to avoid changing AppModals signature too much, 
    // but I can pass it down from MainLayout.

    return {
        isLoading,
        error,
        setError,
        handleGenerate,

        // Quiz config
        questionCount, setQuestionCount,
        difficultyDist, setDifficultyDist,

        // Editor States & Setters
        showQuizEditor, setShowQuizEditor, quizEditorData, setQuizEditorData, openEditQuiz, handleQuizConfirm,

        showMusicEditor, setShowMusicEditor, musicEditorData, setMusicEditorData, openEditMusic, handleMusicConfirm, openManualMusicEditor,
        showConnectDotsEditor, setShowConnectDotsEditor, connectDotsEditorData, setConnectDotsEditorData, openEditConnectDots, handleConnectDotsConfirm,
        showCrosswordEditor, setShowCrosswordEditor, crosswordEditorData, setCrosswordEditorData, handleCrosswordConfirm,
        showDominoEditor, setShowDominoEditor, dominoEditorData, setDominoEditorData, openEditDomino, handleDominoConfirm,

        // Wordsearch
        wordsearchTrigger,
        wordsearchEditData,
        startWordsearchWizard,
        setWordsearchEditData
    };
};
