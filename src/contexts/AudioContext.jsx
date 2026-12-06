import React, { createContext, useContext, useState, useCallback } from 'react';
import { useAudioNarration } from '../hooks/useAudioNarration';
import { useGemini } from './GeminiContext';

const AudioContext = createContext();

export const useAudio = () => {
    const context = useContext(AudioContext);
    if (!context) {
        throw new Error('useAudio must be used within an AudioProvider');
    }
    return context;
};

export const AudioProvider = ({ children }) => {
    const { geminiService } = useGemini();

    const [showVoiceSettings, setShowVoiceSettings] = useState(false);
    const [showAudioRecorder, setShowAudioRecorder] = useState(false);
    const [showLiveVoice, setShowLiveVoice] = useState(false);
    const [isLiveVoiceActive, setIsLiveVoiceActive] = useState(false);
    const [chatLiveVoiceTrigger, setChatLiveVoiceTrigger] = useState(0);

    const triggerChatLiveVoice = useCallback(() => {
        setShowLiveVoice(false);
        setChatLiveVoiceTrigger((prev) => prev + 1);
    }, []);

    // Mantém compatibilidade com hooks internos de narração
    const audio = useAudioNarration(geminiService);

    return (
        <AudioContext.Provider value={{
            ...audio,
            showVoiceSettings,
            setShowVoiceSettings,
            showAudioRecorder,
            setShowAudioRecorder,
            showLiveVoice,
            setShowLiveVoice,
            isLiveVoiceActive,
            setIsLiveVoiceActive,
            chatLiveVoiceTrigger,
            triggerChatLiveVoice
        }}>
            {children}
        </AudioContext.Provider>
    );
};
