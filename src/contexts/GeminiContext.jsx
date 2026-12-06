import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { createGeminiService } from '../services/geminiService';
import {
    AUTO_MODEL_ID,
    TEXT_MODEL_OPTIONS,
    normalizeSelectedModel,
} from '../services/geminiModels';
import { safeLocalStorageGet, safeLocalStorageSet, safeLocalStorageRemove } from '../utils/storage';

const GeminiContext = createContext();

export const useGemini = () => {
    const context = useContext(GeminiContext);
    if (!context) {
        console.warn('useGemini must be used within a GeminiProvider. Retornando contexto vazio para evitar crash no HMR.');
        return {
            apiKey: '',
            setApiKey: () => {},
            apiKeyStatus: 'empty',
            handleApiKeyChange: () => {},
            clearApiKey: () => {},
            geminiService: null,
            systemStatus: null,
            setSystemStatus: () => {},
            selectedModel: AUTO_MODEL_ID,
            setSelectedModel: () => {},
            modelOptions: TEXT_MODEL_OPTIONS,
            lastUsedModel: null,
            showSettings: false,
            setShowSettings: () => {}
        };
    }
    return context;
};

export const GeminiProvider = ({ children }) => {
    const [apiKey, setApiKey] = useState(() => safeLocalStorageGet('gemini_api_key') || '');
    const [apiKeyStatus, setApiKeyStatus] = useState('empty');
    const [systemStatus, setSystemStatus] = useState(null);
    const [lastUsedModel, setLastUsedModel] = useState(null);

    // Model selection state — padrão: Modo Inteligente ('auto')
    const [selectedModel, setSelectedModelState] = useState(() => {
        const saved = safeLocalStorageGet('gemini_selected_model');
        return normalizeSelectedModel(saved);
    });

    const setSelectedModel = useCallback((modelId) => {
        const normalized = normalizeSelectedModel(modelId);
        setSelectedModelState(normalized);
        safeLocalStorageSet('gemini_selected_model', normalized);
    }, []);

    // Settings UI
    const [showSettings, setShowSettings] = useState(() => !safeLocalStorageGet('gemini_api_key'));

    const modelOptions = useMemo(() => TEXT_MODEL_OPTIONS, []);

    // Create Service Instance
    const geminiService = useMemo(() => {
        if (!apiKey) return null;
        return createGeminiService(apiKey, (status) => {
            if (status?.details?.model) {
                setLastUsedModel(status.details.model);
            }
            if (status.type === 'success') {
                setSystemStatus(null);
                return;
            }
            setSystemStatus(status);
            if (status.type === 'error') {
                setTimeout(() => setSystemStatus(null), 5000);
            }
        });
    }, [apiKey]);

    // Validate API Key
    useEffect(() => {
        if (!apiKey) {
            setApiKeyStatus('empty');
            return;
        }
        if (apiKey.length < 10) {
            setApiKeyStatus('invalid');
            return;
        }

        const validate = async () => {
            setApiKeyStatus('validating');
            if (geminiService) {
                const isValid = await geminiService.validateApiKey();
                setApiKeyStatus(isValid ? 'valid' : 'invalid');
                if (isValid) {
                    safeLocalStorageSet('gemini_api_key', apiKey);
                }
            }
        };

        const timer = setTimeout(validate, 800);
        return () => clearTimeout(timer);
    }, [apiKey, geminiService]);

    const handleApiKeyChange = (e) => setApiKey(e.target.value);

    const clearApiKey = () => {
        setApiKey('');
        safeLocalStorageRemove('gemini_api_key');
        setApiKeyStatus('empty');
        setShowSettings(true);
    };

    return (
        <GeminiContext.Provider value={{
            apiKey,
            setApiKey,
            apiKeyStatus,
            handleApiKeyChange,
            clearApiKey,
            geminiService,
            systemStatus,
            setSystemStatus,
            selectedModel,
            setSelectedModel,
            modelOptions,
            lastUsedModel,
            showSettings,
            setShowSettings
        }}>
            {children}
        </GeminiContext.Provider>
    );
};
