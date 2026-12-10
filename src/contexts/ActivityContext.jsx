import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { safeLocalStorageGet, safeLocalStorageSet, safeLocalStorageRemove } from '../utils/storage';
import { IndexedDBService } from '../services/IndexedDBService';
import {
    FileText, MessageSquare, Grid, Music, BrainCircuit, Play, Files, Compass, Brain, Gamepad2, ArrowLeftRight, PieChart, Dices
} from 'lucide-react';

const AUTO_SAVE_DELAY_MS = 600;

const ActivityContext = createContext();

export const ProjectContext = createContext();
export const TabsContext = createContext();
export const FormContext = createContext();
export const UIContext = createContext();

export const useProject = () => useContext(ProjectContext);
export const useTabs = () => useContext(TabsContext);
export const useForm = () => useContext(FormContext);
export const useUI = () => useContext(UIContext);

export const useActivity = () => {
    const project = useContext(ProjectContext);
    const tabs = useContext(TabsContext);
    const form = useContext(FormContext);
    const ui = useContext(UIContext);
    
    if (!project) {
        throw new Error('useActivity must be used within an ActivityProvider');
    }
    
    return useMemo(() => ({
        ...project,
        ...tabs,
        ...form,
        ...ui
    }), [project, tabs, form, ui]);
};

export const ActivityProvider = ({ children }) => {
    // --- WORKSPACE/PROJECT STATE ---
    const [projectId, setProjectId] = useState(null);
    const [projectName, setProjectName] = useState('Carregando...');
    const [isLoadingProject, setIsLoadingProject] = useState(true);

    // --- TABS & CLASSES STATE ---
    const [tabs, setTabs] = useState([]);
    const [activeTabId, setActiveTabId] = useState(null);
    const [classes, setClasses] = useState([]);

    // --- INITIALIZE WORKSPACE ---
    useEffect(() => {
        const initProject = async () => {
            const params = new URLSearchParams(window.location.search);
            let pid = params.get('project_id');
            if (!pid) {
                pid = safeLocalStorageGet('dracker_last_project') || 'proj_default';
                const newurl = window.location.protocol + "//" + window.location.host + window.location.pathname + '?project_id=' + pid;
                window.history.replaceState({path:newurl},'',newurl);
            }
            
            safeLocalStorageSet('dracker_last_project', pid);
            setProjectId(pid);

            const project = await IndexedDBService.getProject(pid);
            if (project) {
                setTabs(project.tabs?.length > 0 ? project.tabs : [{ id: 'about_system', title: 'Nova Atividade', type: 'about_system', content: '' }]);
                setClasses(project.classes || []);
                setProjectName(project.name || 'Meu Projeto');
                
                const savedActive = safeLocalStorageGet(`active_tab_${pid}`);
                setActiveTabId(savedActive || 'about_system');
            } else {
                // Fallback to legacy local storage to migrate existing users seamlessly
                let legacyTabs = [];
                let legacyClasses = [];
                if (pid === 'proj_default') {
                    try {
                        const savedTabs = safeLocalStorageGet('atividade_adaptada_tabs');
                        const savedClasses = safeLocalStorageGet('atividade_adaptada_classes');
                        legacyTabs = savedTabs ? JSON.parse(savedTabs) : [];
                        legacyClasses = savedClasses ? JSON.parse(savedClasses) : [];
                    } catch(e) {}
                }
                
                const initialTabs = legacyTabs.length > 0 ? legacyTabs : [{ id: 'about_system', title: 'Nova Atividade', type: 'about_system', content: '' }];
                
                await IndexedDBService.saveProjectState(pid, {
                    name: pid === 'proj_default' ? 'Projeto Principal' : 'Novo Projeto',
                    tabs: initialTabs,
                    classes: legacyClasses
                });
                
                setTabs(initialTabs);
                setClasses(legacyClasses);
                setActiveTabId('about_system');
                setProjectName(pid === 'proj_default' ? 'Projeto Principal' : 'Novo Projeto');
            }
            
            setIsLoadingProject(false);
        };
        initProject();
    }, []);

    // --- FORM STATE ---
    const [topic, setTopic] = useState('');
    const [lessonDetails, setLessonDetails] = useState('');
    const [activityType, setActivityType] = useState('about_system');
    const [difficulty, setDifficulty] = useState('Ensino Fundamental I - 1º ao 3º Ano (6 a 8 anos)');
    const [selectedClassId, setSelectedClassId] = useState('');

    // --- OFFICIAL CLASS SESSION STATE (GLOBAL) ---
    const [officialSession, setOfficialSession] = useState(() => {
        try {
            const saved = safeLocalStorageGet('dracker_official_session');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed && parsed.isClassActive) return parsed;
            }
        } catch (_) {}
        return {
            isClassActive: false,
            classId: null,
            className: '',
            currentSessionId: null,
            sessionStartTime: null,
            plannedDurationMinutes: 50
        };
    });

    useEffect(() => {
        try {
            if (officialSession?.isClassActive) {
                safeLocalStorageSet('dracker_official_session', JSON.stringify(officialSession));
            } else {
                safeLocalStorageRemove('dracker_official_session');
            }
        } catch (_) {}
    }, [officialSession]);

    const startOfficialClass = (classId, durationMinutes = 50) => {
        const now = Date.now();
        const newSessionId = 'sess_' + now;
        const targetClass = (classes || []).find(c => String(c.id) === String(classId)) || null;
        const sessionObj = {
            isClassActive: true,
            classId: targetClass ? targetClass.id : (classId || null),
            className: targetClass ? targetClass.name : 'Turma Geral',
            currentSessionId: newSessionId,
            sessionStartTime: now,
            plannedDurationMinutes: durationMinutes || 50
        };
        setOfficialSession(sessionObj);
        safeLocalStorageSet('dracker_official_session', JSON.stringify(sessionObj));

        window.dispatchEvent(new CustomEvent('dracker_official_class_started', {
            detail: sessionObj
        }));

        if (activeActivity?.id) {
            updateActivityData(activeActivity.id, {
                isClassActive: true,
                currentSessionId: newSessionId,
                sessionStartTime: now,
                classId: targetClass ? targetClass.id : activeActivity.classId
            });
        }
        return sessionObj;
    };

    const endOfficialClass = () => {
        const ended = { ...officialSession };
        setOfficialSession({
            isClassActive: false,
            classId: null,
            className: '',
            currentSessionId: null,
            sessionStartTime: null,
            plannedDurationMinutes: 50
        });
        safeLocalStorageRemove('dracker_official_session');

        window.dispatchEvent(new CustomEvent('dracker_official_class_ended', {
            detail: ended
        }));

        if (activeActivity?.id) {
            updateActivityData(activeActivity.id, {
                isClassActive: false
            });
        }
    };

    const updateActiveSessionClass = (classId) => {
        const targetClass = (classes || []).find(c => String(c.id) === String(classId));
        setOfficialSession(prev => ({
            ...prev,
            classId: targetClass ? targetClass.id : classId,
            className: targetClass ? targetClass.name : prev.className
        }));
    };

    // --- IMAGE GENERATION STATE ---
    const [imagePrompt, setImagePrompt] = useState('');
    const [imageSize, setImageSize] = useState('1K');
    const [imageStyle, setImageStyle] = useState('infantil-desenho');
    // Note: imagePng is usually result state, but can be here too
    const [imagePng, setImagePng] = useState('');

    // --- HANGMAN STATE ---
    const [hangmanBatch, setHangmanBatch] = useState(null); // { words: [], results: {} }

    // --- UI STATE ---
    const [isEditing, setIsEditing] = useState(false);
    const [tabSelectionModal, setTabSelectionModal] = useState({
        isOpen: false,
        type: ''
    });

    // --- PERSISTENCE EFFECT (Auto-Save com debounce) ---
    // Agrupa alterações rápidas (digitação, arrastar abas) em uma única gravação.
    // O último estado é gravado também ao ocultar/fechar a página, evitando perda de dados.
    const pendingSaveRef = React.useRef(null);

    useEffect(() => {
        if (isLoadingProject || !projectId) return;

        const save = () => {
            pendingSaveRef.current = null;
            IndexedDBService.saveProjectState(projectId, {
                name: projectName,
                tabs,
                classes
            }).catch(console.error);

            // Espelho leve das turmas: ainda lido por VersionedBackupService/useBackupSystem.
            // (O espelho completo das abas foi removido: era custoso e não é lido por ninguém.)
            safeLocalStorageSet('atividade_adaptada_classes', JSON.stringify(classes));
        };

        pendingSaveRef.current = save;
        const timer = setTimeout(save, AUTO_SAVE_DELAY_MS);

        const flush = () => {
            if (pendingSaveRef.current) {
                clearTimeout(timer);
                pendingSaveRef.current();
            }
        };
        const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };

        window.addEventListener('beforeunload', flush);
        document.addEventListener('visibilitychange', onVisibility);

        return () => {
            clearTimeout(timer);
            window.removeEventListener('beforeunload', flush);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [tabs, classes, projectId, projectName, isLoadingProject]);

    useEffect(() => {
        if (projectId && activeTabId) {
            safeLocalStorageSet(`active_tab_${projectId}`, activeTabId);
        }
    }, [activeTabId, projectId]);

    // --- DERIVED STATE ---
    const activeActivity = useMemo(() => {
        if (activityType === 'about_system' || activityType === 'dashboard' || activityType === 'merge_pdf' || activityType === 'reports') return null;
        const foundActive = tabs.find(t => t.id === activeTabId && !t.hidden);
        if (foundActive) return foundActive;
        const foundAnyVisibleOfSameType = tabs.find(t => !t.hidden && t.type === activityType);
        if (foundAnyVisibleOfSameType) return foundAnyVisibleOfSameType;
        return tabs.find(t => t.id === activeTabId) || null;
    }, [tabs, activeTabId, activityType]);

    // --- ACTIONS ---
    const addActivityTab = (activityData, options = {}) => {
        const { activate = true } = options;
        const timestamp = Date.now();
        const tabId = timestamp.toString();

        setTabs(prev => {
            let finalTitle = activityData.title || 'Atividade';
            
            // Lógica de Desambiguação de Título (#N) se já existirem abas no mesmo estúdio com título igual ou similar
            const baseTitleClean = finalTitle.replace(/\s+#\d+$/, '').trim();
            const sameTypeTabs = prev.filter(t => t.type === activityData.type && !t.hidden);
            const matchingTabs = sameTypeTabs.filter(t => {
                const tBase = (t.title || '').replace(/\s+#\d+$/, '').trim();
                return tBase.toLowerCase() === baseTitleClean.toLowerCase();
            });

            if (matchingTabs.length > 0) {
                let maxNum = 1;
                matchingTabs.forEach(t => {
                    const match = (t.title || '').match(/#(\d+)$/);
                    if (match) {
                        const num = parseInt(match[1], 10);
                        if (num >= maxNum) maxNum = num;
                    } else {
                        maxNum = Math.max(maxNum, 1);
                    }
                });
                finalTitle = `${baseTitleClean} #${maxNum + 1}`;
            }

            const newTab = {
                id: tabId,
                createdAt: timestamp,
                lastAccessed: timestamp,
                isPinned: false,
                ...activityData,
                title: finalTitle
            };
            return [...prev, newTab];
        });
        if (activate) {
            setActiveTabId(tabId);
            if (activityData.type) {
                setActivityType(activityData.type);
            }
            if (activityData.type !== 'chat_dracker' && activityData.title) {
                setTopic(activityData.title);
            }
        }
        return tabId;
    };

    const renameTab = (id, newTitle) => {
        setTabs(prev => prev.map(t => t.id === id ? { ...t, title: newTitle } : t));
        if (activeTabId === id) {
            setTopic(newTitle);
        }
    };

    const pinTab = (id) => {
        setTabs(prev => prev.map(t => t.id === id ? { ...t, isPinned: !t.isPinned } : t));
    };

    const duplicateTab = (id) => {
        const timestamp = Date.now();
        const tabId = timestamp.toString();
        setTabs(prev => {
            const sourceTab = prev.find(t => t.id === id);
            if (!sourceTab) return prev;
            const newTab = {
                ...sourceTab,
                id: tabId,
                createdAt: timestamp,
                isPinned: false,
                title: `${sourceTab.title || 'Atividade'} (Cópia)`
            };
            return [...prev, newTab];
        });
        setActiveTabId(tabId);
    };

    const closeOtherTabs = (id) => {
        const timestamp = Date.now();
        setTabs(prev => {
            const targetTab = prev.find(t => t.id === id);
            if (!targetTab) return prev;
            return prev.map(t => {
                if (t.id === id || t.isPinned || t.type !== targetTab.type) return t;
                return { ...t, hidden: true, closedAt: timestamp };
            });
        });
        setActiveTabId(id);
    };

    const closeAllTabs = (type) => {
        const timestamp = Date.now();
        setTabs(prev => {
            const newTabs = prev.map(t => {
                if (t.isPinned || (type && t.type !== type)) return t;
                return { ...t, hidden: true, closedAt: timestamp };
            });
            const visibleOfCurrent = newTabs.filter(t => !t.hidden && (!type || t.type === type));
            if (visibleOfCurrent.length > 0) {
                setActiveTabId(visibleOfCurrent[visibleOfCurrent.length - 1].id);
                return newTabs;
            } else if (type) {
                const fallbackTabId = `${type}-${timestamp}`;
                const fallbackTab = {
                    id: fallbackTabId,
                    title: 'Nova Atividade',
                    type: type,
                    content: '',
                    createdAt: timestamp
                };
                setActiveTabId(fallbackTabId);
                return [...newTabs, fallbackTab];
            } else {
                setActiveTabId('about_system');
                setActivityType('about_system');
                return newTabs;
            }
        });
    };

    const closeTab = (id, e) => {
        if (e) e.stopPropagation();
        const timestamp = Date.now();
        setTabs(prev => {
            const targetTab = prev.find(t => t.id === id);
            if (!targetTab) return prev;

            const newTabs = prev.map(t => t.id === id ? { ...t, hidden: true, closedAt: timestamp } : t);
            const visibleOfSameType = newTabs.filter(t => !t.hidden && t.type === targetTab.type);

            if (activeTabId === id) {
                if (visibleOfSameType.length > 0) {
                    setActiveTabId(visibleOfSameType[visibleOfSameType.length - 1].id);
                } else {
                    const fallbackTabId = `${targetTab.type}-${timestamp}`;
                    const fallbackTab = {
                        id: fallbackTabId,
                        title: 'Nova Atividade',
                        type: targetTab.type,
                        content: '',
                        createdAt: timestamp
                    };
                    setActiveTabId(fallbackTabId);
                    return [...newTabs, fallbackTab];
                }
            }
            return newTabs;
        });
    };

    const reopenTab = (id) => {
        setTabs(prev => prev.map(t => t.id === id ? { ...t, hidden: false, closedAt: null } : t));
        setActiveTabId(id);
    };

    const reopenLastClosedTab = (type) => {
        const closedOfCurrent = tabs.filter(t => t.hidden && (!type || t.type === type));
        if (closedOfCurrent.length === 0) return;
        const lastClosed = [...closedOfCurrent].sort((a, b) => (b.closedAt || 0) - (a.closedAt || 0))[0] || closedOfCurrent[closedOfCurrent.length - 1];
        if (lastClosed) {
            reopenTab(lastClosed.id);
        }
    };

    const deleteTab = (id, e) => {
        if (e) e.stopPropagation();
        const timestamp = Date.now();
        setTabs(prev => {
            const targetTab = prev.find(t => t.id === id);
            if (!targetTab) return prev;

            const newTabs = prev.filter(t => t.id !== id);
            const visibleOfSameType = newTabs.filter(t => !t.hidden && t.type === targetTab.type);

            if (activeTabId === id) {
                if (visibleOfSameType.length > 0) {
                    setActiveTabId(visibleOfSameType[visibleOfSameType.length - 1].id);
                } else {
                    const fallbackTabId = `${targetTab.type}-${timestamp}`;
                    const fallbackTab = {
                        id: fallbackTabId,
                        title: 'Nova Atividade',
                        type: targetTab.type,
                        content: '',
                        createdAt: timestamp
                    };
                    setActiveTabId(fallbackTabId);
                    return [...newTabs, fallbackTab];
                }
            }
            return newTabs;
        });
    };

    const handleTabsReorder = (reorderedTabs) => setTabs(reorderedTabs);

    const selectActivityTab = (tabId) => {
        let selectedTab = tabs.find(t => t.id === tabId);
        if (!selectedTab && typeof tabId === 'string') {
            selectedTab = tabs.find(t => t.type === tabId && !t.hidden);
        }
        if (selectedTab) {
            setActiveTabId(selectedTab.id);
            setActivityType(selectedTab.type);
            setTopic(selectedTab.title || '');
            setTabs(prev => prev.map(t => t.id === selectedTab.id ? { ...t, lastAccessed: Date.now() } : t));
        } else if (tabId && typeof tabId === 'string') {
            handleActivityTypeChange(tabId);
        }
    };

    // Activity Switch Logic
    const handleActivityTypeChange = (type) => {
        if (type === 'about_system' || type === 'dashboard' || type === 'merge_pdf' || type === 'reports') {
            setActivityType(type);
            setActiveTabId(null);
            return;
        }
        const existingTabs = tabs.filter(t => t.type === type && !t.hidden);
        if (existingTabs.length > 0) {
            const getTimestamp = (tab) => {
                if (tab.lastAccessed && !isNaN(tab.lastAccessed)) return tab.lastAccessed;
                if (tab.createdAt && !isNaN(new Date(tab.createdAt).getTime())) return new Date(tab.createdAt).getTime();
                const digits = String(tab.id).replace(/\D/g, '');
                const num = parseInt(digits, 10);
                return (!isNaN(num) && num > 1000000000000) ? num : 0;
            };
            const sorted = [...existingTabs].sort((a, b) => getTimestamp(b) - getTimestamp(a));
            const latestTab = sorted[0];
            selectActivityTab(latestTab.id);
        } else {
            setActivityType(type);
            setActiveTabId(null);
        }
    };

    const handleTabSelection = (tabId) => {
        selectActivityTab(tabId);
        setTabSelectionModal({ isOpen: false, type: '' });
    };

    const handleCreateNewFromModal = () => {
        setActivityType(tabSelectionModal.type);
        setActiveTabId(null);
        setTabSelectionModal({ isOpen: false, type: '' });
    };

    // --- CONSTANTS ---
    const activityOptions = useMemo(() => [
        { id: 'quiz', label: 'Quiz / Questões', icon: <FileText className="w-4 h-4" /> },
        { id: 'wordsearch', label: 'Caça-Palavras', icon: <Grid className="w-4 h-4" /> },
        { id: 'crossword', label: 'Palavras Cruzadas', icon: <Grid className="w-4 h-4" /> },
        { id: 'trading_cards', label: 'Criador de Cards', icon: <Grid className="w-4 h-4" /> },
        { id: 'summary', label: 'Metodologia Ativa', icon: <MessageSquare className="w-4 h-4" /> },
        { id: 'rpg', label: 'Mestre RPG', icon: <Compass className="w-4 h-4" /> },
        { id: 'domino', label: 'Dominó Pedagógico', icon: <Grid className="w-4 h-4" /> },

        { id: 'memory', label: 'Jogo da Memória', icon: <Brain className="w-4 h-4" /> },
        { id: 'connect_dots', label: 'Liga Pontos', icon: <BrainCircuit className="w-4 h-4" /> },


        { id: 'hangman', label: 'Jogo da Forca', icon: <Gamepad2 className="w-4 h-4" /> },
        { id: 'merge_pdf', label: 'Unir PDFs', icon: <Files className="w-4 h-4" /> },
        { id: 'number_line', label: 'Reta Numérica', icon: <ArrowLeftRight className="w-4 h-4" /> },
        { id: 'fractions', label: 'Frações e Operações', icon: <PieChart className="w-4 h-4" /> },
        { id: 'roulette', label: 'Roleta', icon: <Dices className="w-4 h-4" /> },
    ], []);

    const difficultyOptions = useMemo(() => [
        { id: 'Educação Infantil (4 a 5 anos)', label: 'Educação Infantil (4 a 5 anos)' },
        { id: 'Ensino Fundamental I - 1º ao 3º Ano (6 a 8 anos)', label: 'Fundamental I - 1º ao 3º Ano (6 a 8 anos)' },
        { id: 'Ensino Fundamental I - 4º e 5º Ano (9 a 10 anos)', label: 'Fundamental I - 4º e 5º Ano (9 a 10 anos)' },
        { id: 'Ensino Fundamental II - 6º ao 9º Ano (11 a 14 anos)', label: 'Fundamental II - 6º ao 9º Ano (11 a 14 anos)' },
        { id: 'Ensino Médio - 1ª a 3ª Série (15 a 17 anos)', label: 'Ensino Médio - 1ª a 3ª Série (15 a 17 anos)' },
    ], []);

    const normalizedDifficulty = useMemo(() => {
        if (difficulty === 'easy') return 'Ensino Fundamental I - 1º ao 3º Ano (6 a 8 anos)';
        if (difficulty === 'medium') return 'Ensino Fundamental II - 6º ao 9º Ano (11 a 14 anos)';
        if (difficulty === 'hard') return 'Ensino Médio - 1ª a 3ª Série (15 a 17 anos)';
        return difficulty || 'Ensino Fundamental I - 1º ao 3º Ano (6 a 8 anos)';
    }, [difficulty]);

    const setNormalizedDifficulty = (val) => {
        if (val === 'easy') setDifficulty('Ensino Fundamental I - 1º ao 3º Ano (6 a 8 anos)');
        else if (val === 'medium') setDifficulty('Ensino Fundamental II - 6º ao 9º Ano (11 a 14 anos)');
        else if (val === 'hard') setDifficulty('Ensino Médio - 1ª a 3ª Série (15 a 17 anos)');
        else setDifficulty(val);
    };

    // Sync Form with Active Activity
    useEffect(() => {
        if (activeActivity) {
            setTopic(activeActivity.title || '');
            
            // Atualiza o título da aba do navegador
            if (activeActivity.title && activeActivity.title !== 'Sem título') {
                document.title = `${activeActivity.title} - Drácker Adapta`;
            } else {
                document.title = 'Drácker Adapta';
            }

            if (['quiz', 'wordsearch', 'crossword', 'trading_cards', 'summary', 'simplify', 'connect_dots', 'video_gallery', 'memory', 'rpg', 'chat_dracker', 'about_system', 'number_line', 'fractions', 'roulette'].includes(activeActivity.type)) {
                setActivityType(activeActivity.type);
            }
        }
    }, [activeActivity]);

    // Safeguard: Sincroniza activityType automaticamente se activeTabId apontar para uma atividade válida
    useEffect(() => {
        if (activeTabId && activeTabId !== 'about_system') {
            const currentTab = tabs.find(t => t.id === activeTabId);
            if (currentTab && currentTab.type && currentTab.type !== 'about_system' && activityType === 'about_system') {
                setActivityType(currentTab.type);
                if (currentTab.title) setTopic(currentTab.title);
            }
        }
    }, [activeTabId, tabs, activityType]);

    const updateActivityData = (tabId, newData) => {
        setTabs(prev => prev.map(t => {
            if (t.id === tabId) {
                return { ...t, ...newData };
            }
            return t;
        }));
    };

    const saveClassUpdates = (classId, updater) => {
        if (!classId) return;
        let updatedClass = null;
        setClasses(prevClasses => {
            const safePrev = Array.isArray(prevClasses) ? prevClasses : [];
            const existingClass = safePrev.find(c => String(c.id) === String(classId));
            if (existingClass) {
                updatedClass = updater(existingClass);
                return safePrev.map(c => String(c.id) === String(classId) ? updatedClass : c);
            }
            return prevClasses;
        });

        // Atualiza a activity atual caso ela esteja com essa turma carregada
        if (updatedClass && activeActivity && (String(activeActivity.classId) === String(classId) || String(activeActivity.classData?.id) === String(classId))) {
            updateActivityData(activeActivity.id, {
                classData: updatedClass
            });
        }
    };

    const updateStudentInClass = (classId, studentId, updates, historyEntry = null) => {
        saveClassUpdates(classId, prev => {
            const newStudents = (prev.students || []).map(s => {
                if (String(s.id) === String(studentId)) {
                    const updatedStudent = { ...s, ...updates };
                    if (historyEntry) {
                        updatedStudent.history = [...(s.history || []), historyEntry];
                    }
                    return updatedStudent;
                }
                return s;
            });
            return { ...prev, students: newStudents };
        });
    };

    const projectValue = useMemo(() => ({
        projectId, projectName, setProjectName, isLoadingProject,
        classes, setClasses, saveClassUpdates, updateStudentInClass,
        officialSession, setOfficialSession,
        startOfficialClass, endOfficialClass, updateActiveSessionClass,
        isClassActive: !!officialSession?.isClassActive
    }), [projectId, projectName, isLoadingProject, classes, activeActivity, officialSession]);

    const tabsValue = useMemo(() => ({
        tabs, setTabs,
        activeTabId, setActiveTabId,
        activeActivity,
        addActivityTab, closeTab, deleteTab, handleTabsReorder,
        renameTab, pinTab, duplicateTab, closeOtherTabs, closeAllTabs,
        reopenTab, reopenLastClosedTab,
        updateActivityData, selectActivityTab,
        handleActivityTypeChange, handleTabSelection, handleCreateNewFromModal
    }), [
        tabs, activeTabId, activeActivity, tabSelectionModal
    ]);

    const formValue = useMemo(() => ({
        topic, setTopic,
        lessonDetails, setLessonDetails,
        selectedClassId, setSelectedClassId,
        activityType, setActivityType,
        difficulty: normalizedDifficulty, setDifficulty: setNormalizedDifficulty,
        activityOptions, difficultyOptions
    }), [topic, lessonDetails, selectedClassId, activityType, normalizedDifficulty, activityOptions, difficultyOptions]);

    const uiValue = useMemo(() => ({
        imagePrompt, setImagePrompt,
        imageSize, setImageSize,
        imageStyle, setImageStyle,
        imagePng, setImagePng,
        hangmanBatch, setHangmanBatch,
        isEditing, setIsEditing,
        tabSelectionModal, setTabSelectionModal
    }), [imagePrompt, imageSize, imageStyle, imagePng, hangmanBatch, isEditing, tabSelectionModal]);

    return (
        <ProjectContext.Provider value={projectValue}>
            <TabsContext.Provider value={tabsValue}>
                <FormContext.Provider value={formValue}>
                    <UIContext.Provider value={uiValue}>
                        {children}
                    </UIContext.Provider>
                </FormContext.Provider>
            </TabsContext.Provider>
        </ProjectContext.Provider>
    );
};
