/**
 * Serviço para interação com a API Gemini
 * Centraliza toda a lógica de comunicação com a API, incluindo:
 * - Roteamento inteligente entre modelos especializados (Gemini 4 / 3.8 / 3.6 / 3.5 / Decision / Nano Banana / TTS / Transcribe / Live)
 * - Retry com backoff exponencial e cadeia de fallback resiliente
 * - Gerenciamento de rate limiting
 * - Conversão de áudio (TTS), transcrição (STT) e geração de imagens
 */

import { safeJSONParse } from '../utils/jsonUtils';
import { shuffleInPlace } from '../utils/array';
import {
  AUTO_MODEL_ID,
  GEMINI_MODELS,
  TASK_MODEL_PROFILES,
  getModelDisplayName,
  normalizeSelectedModel,
  resolveTextModelChain,
  resolveTTSModelChain,
} from './geminiModels';
import {
  createLiveVoiceSession,
  createLiveTranslateSession,
  createLiveTranscriptionSession,
} from './geminiLiveService';

const API_ROOT = 'https://generativelanguage.googleapis.com';
const DEFAULT_MODEL = AUTO_MODEL_ID;

async function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Falha ao converter arquivo de áudio para Base64.'));
    reader.readAsDataURL(blob);
  });
}

class GeminiService {
  constructor(apiKey, statusCallback = null) {
    this.apiKey = apiKey;
    this.baseUrl = 'https://generativelanguage.googleapis.com/v1beta/models';
    this.lastRequestTime = 0;
    this.minRequestInterval = 1200; // Intervalo suave entre requisições para evitar throttling
    this.statusCallback = statusCallback; // Callback para reportar status
    this.lastUsedModel = null;
    this.lastRoutingInfo = null;
    this._modelCooldownUntil = new Map();
    this._nanoBananaQuotaCooldownUntil = 0;
    this._freeImageCooldownUntil = 0;
  }

  /**
   * Atualiza a chave da API
   */
  setApiKey(apiKey) {
    if (this.apiKey !== apiKey) {
      this._modelCooldownUntil.clear();
      this._nanoBananaQuotaCooldownUntil = 0;
    }
    this.apiKey = apiKey;
  }

  /**
   * Reporta status para o callback
   */
  reportStatus(type, message, details = {}) {
    if (this.statusCallback) {
      this.statusCallback({ type, message, details, timestamp: Date.now() });
    }
  }

  /**
   * Valida a chave de API testando uma chamada simples (listar modelos)
   */
  async validateApiKey() {
    try {
      // Tenta listar modelos (requisição leve)
      const response = await fetch(`${API_ROOT}/v1beta/models`, {
        headers: { 'x-goog-api-key': this.apiKey }
      });
      return response.ok;
    } catch (e) {
      return false;
    }
  }

  /**
   * Aguarda o intervalo mínimo entre requisições (rate limiting)
   */
  async enforceRateLimit() {
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;

    if (timeSinceLastRequest < this.minRequestInterval) {
      const waitTime = this.minRequestInterval - timeSinceLastRequest;
      const seconds = Math.ceil(waitTime / 1000);
      this.reportStatus('rate-limit', `Aguardando ${seconds}s (limite de taxa)`, { waitTime });
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }

    this.lastRequestTime = Date.now();
  }

  /**
   * Executa classificação/roteamento calibrado com o Gemini Decision 1 (zero tokens de saída).
   * Endpoint oficial: POST /v1beta/decisions
   */
  async makeDecision(input, questions, options = {}) {
    if (!this.apiKey) {
      throw new Error('Chave de API não informada.');
    }

    const { timeoutMs = 2500 } = options;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${API_ROOT}/v1beta/decisions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          model: GEMINI_MODELS.DECISION_1,
          input,
          questions,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error?.message || `Decisions API HTTP ${response.status}`);
      }

      const data = await response.json();
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Classifica a complexidade de uma solicitação livre ou turno de chat usando
   * gemini-decision-1 (com fallback heurístico instantâneo caso indisponível).
   */
  async classifyTaskComplexity(text, contextType = 'chat') {
    const cleanText = String(text || '').trim();
    if (!cleanText) {
      return {
        tier: 'balanced',
        taskType: contextType === 'chat' ? 'chat_balanced' : 'general',
        source: 'heuristic',
      };
    }

    // Heurística instantânea para entradas muito curtas (evita chamada extra de rede)
    const lower = cleanText.toLowerCase();
    if (cleanText.length <= 28 && /^(1|2|3|sim|não|nao|ok|olá|ola|oi|bom dia|boa tarde|obrigado|valeu|pode ser|concordo|história|historia|metodologia|questionamentos)\b/.test(lower)) {
      return {
        tier: 'quick',
        taskType: contextType === 'chat' ? 'chat_quick' : 'hangman_hint',
        source: 'heuristic',
      };
    }

    try {
      const decision = await this.makeDecision(cleanText.slice(0, 3000), {
        complexity: {
          type: 'choice',
          instructions:
            'Classifique a complexidade pedagógica e cognitiva necessária para responder a esta solicitação de um professor.',
          criteria: {
            quick:
              'Pergunta curta, confirmação simples, escolha de opção, dica rápida ou resposta breve e direta.',
            balanced:
              'Atividade estruturada padrão, lista de questões, explicação curricular ou conversa pedagógica normal.',
            complex:
              'Plano de aula completo, metodologia ativa fundamentada, narrativa longa, história infantil rica, RPG, diagnóstico pedagógico aprofundado ou raciocínio matemático/científico em múltiplas etapas.',
          },
        },
      });

      const choice = decision?.answers?.complexity?.choice;
      if (choice === 'complex') {
        return {
          tier: 'complex',
          taskType: 'chat_complex',
          source: GEMINI_MODELS.DECISION_1,
          confidence: decision?.answers?.complexity?.confidence ?? null,
        };
      }
      if (choice === 'quick') {
        return {
          tier: 'quick',
          taskType: 'chat_quick',
          source: GEMINI_MODELS.DECISION_1,
          confidence: decision?.answers?.complexity?.confidence ?? null,
        };
      }
      if (choice === 'balanced') {
        return {
          tier: 'balanced',
          taskType: contextType === 'chat' ? 'chat_balanced' : 'general',
          source: GEMINI_MODELS.DECISION_1,
          confidence: decision?.answers?.complexity?.confidence ?? null,
        };
      }
    } catch (err) {
      console.warn('[GeminiService] Roteador gemini-decision-1 indisponível, usando heurística local:', err.message);
    }

    // Fallback heurístico determinístico
    const isComplex =
      cleanText.length > 260 ||
      /(plano de aula|metodologia ativa|hist[óo]ria|sequ[êe]ncia did[áa]tica|fundamenta[çc][ãa]o|bncc|avalia[çc][ãa]o|adapta[çc][ãa]o curricular|neuroci[êe]ncia|parecer|relat[óo]rio|passo a passo|rpg|livro)/i.test(
        cleanText
      );

    if (isComplex) {
      return { tier: 'complex', taskType: 'chat_complex', source: 'heuristic' };
    }
    if (cleanText.length < 60) {
      return { tier: 'quick', taskType: 'chat_quick', source: 'heuristic' };
    }
    return {
      tier: 'balanced',
      taskType: contextType === 'chat' ? 'chat_balanced' : 'general',
      source: 'heuristic',
    };
  }

  /**
   * Extrai texto útil ignorando blocos de raciocínio interno (`thought: true`).
   */
  extractTextFromCandidate(data) {
    const candidate = data?.candidates?.[0];
    const finishReason = candidate?.finishReason;

    if (finishReason && finishReason !== 'STOP') {
      console.warn(`[GeminiService] Aviso: finishReason é ${finishReason}`);
    }

    const parts = candidate?.content?.parts || [];
    const textParts = parts.filter((p) => p.text && !p.thought).map((p) => p.text);
    return textParts.join('') || parts.find((p) => p.text)?.text || '';
  }

  /**
   * Faz requisição para a API com retry e backoff exponencial
   */
  async request(model, payload, options = {}) {
    const {
      maxRetries = 3,
      initialDelay = 1500,
      maxDelay = 30000,
      apiVersion = 'v1beta',
    } = options;

    let lastError = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const resolvedVersion = options.apiVersion || apiVersion || 'v1beta';
        const url = `${API_ROOT}/${resolvedVersion}/models/${model}:generateContent`;

        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
          body: JSON.stringify(payload),
        });

        // Trata erros de overload/rate limit
        if (response.status === 503) {
          throw new Error('OVERLOADED');
        }
        if (response.status === 429) {
          const errorData = await response.json().catch(() => ({}));
          const detail = errorData.error?.message || 'Limite de requisições';

          const match = detail.match(/retry in (\d+(\.\d+)?)s/);
          let userMessage = 'Limite de uso da API atingido. ';

          if (match) {
            const seconds = Math.ceil(parseFloat(match[1]));
            userMessage += `Por favor, aguarde ${seconds} segundos antes de tentar novamente.`;
          } else {
            userMessage += 'Tente novamente em alguns instantes.';
          }

          const err = new Error(`RATE_LIMIT: ${userMessage}`);
          err.status = 429;
          throw err;
        }

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          const err = new Error(errorData.error?.message || `HTTP ${response.status}`);
          err.status = response.status;
          throw err;
        }

        const data = await response.json();

        // Verifica erros na resposta
        if (data.error) {
          const errorMsg = data.error.message?.toLowerCase() || '';
          if (
            errorMsg.includes('overloaded') ||
            errorMsg.includes('resource') ||
            data.error.code === 503
          ) {
            throw new Error('OVERLOADED');
          }
          const err = new Error(data.error.message || 'Erro desconhecido');
          err.status = data.error.code;
          throw err;
        }

        this.lastUsedModel = model;
        this.reportStatus('success', 'Concluído', { model });
        return data;
      } catch (error) {
        lastError = error;
        const isOverloaded =
          error.message === 'OVERLOADED' || error.message.toLowerCase().includes('overloaded');

        if (!isOverloaded || attempt >= maxRetries) {
          break;
        }

        const baseDelay = initialDelay * Math.pow(2, attempt);
        const jitter = Math.random() * 800;
        const delay = Math.min(baseDelay + jitter, maxDelay);
        const seconds = Math.round(delay / 1000);

        this.reportStatus(
          'retry',
          `Tentativa ${attempt + 1}/${maxRetries} (${getModelDisplayName(model)}) - Aguardando ${seconds}s`,
          { attempt: attempt + 1, maxRetries, delay, seconds, model }
        );
        console.log(`[GeminiService] Retry ${model} (${attempt + 1}/${maxRetries}) em ${seconds}s...`);

        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }

    throw lastError;
  }

  /**
   * Executa uma requisição percorrendo automaticamente a cadeia de modelos
   * do mais adequado ao fallback mais resiliente, com failover instantâneo em 503
   * e memória temporária de cooldown para modelos sobrecarregados.
   */
  async executeWithModelChain(modelChain, payload, options = {}) {
    const { taskType = 'general', maxRetriesPerModel = 1, routingSource = 'profile' } = options;
    const now = Date.now();

    // Prioriza modelos saudáveis (fora de cooldown 503), mantendo os em cooldown ao final como última reserva
    const healthyModels = modelChain.filter(
      (m) => (this._modelCooldownUntil.get(m) || 0) <= now
    );
    const cooledModels = modelChain.filter(
      (m) => (this._modelCooldownUntil.get(m) || 0) > now
    );
    const orderedChain = [...healthyModels, ...cooledModels];

    let lastError = null;

    for (let i = 0; i < orderedChain.length; i++) {
      const candidateModel = orderedChain[i];
      const profileLabel = TASK_MODEL_PROFILES[taskType]?.label || 'Geração IA';
      const hasMoreFallbacks = i < orderedChain.length - 1;

      this.lastRoutingInfo = {
        model: candidateModel,
        taskType,
        taskLabel: profileLabel,
        routingSource,
        isFallback: i > 0 || cooledModels.length > 0,
        timestamp: Date.now(),
      };

      this.reportStatus(
        i === 0 ? 'model_selected' : 'fallback',
        i === 0
          ? `${profileLabel} • ${getModelDisplayName(candidateModel)}`
          : `Alternando para ${getModelDisplayName(candidateModel)}...`,
        this.lastRoutingInfo
      );

      // Remove thinkingConfig para modelos que não suportam thinkingLevel
      const supportsThinkingLevel =
        candidateModel === GEMINI_MODELS.HYDROGEN || candidateModel === GEMINI_MODELS.FLASH_38;
      let payloadForModel = payload;
      if (!supportsThinkingLevel && payload?.generationConfig?.thinkingConfig) {
        const restGenConfig = { ...payload.generationConfig };
        delete restGenConfig.thinkingConfig;
        payloadForModel = {
          ...payload,
          generationConfig: restGenConfig,
        };
      }

      try {
        console.log(
          `[GeminiService] [${taskType}] Tentando modelo ${i + 1}/${orderedChain.length}: ${candidateModel}`
        );

        // Quando ainda há fallbacks disponíveis, falha rápido no primeiro 503 em vez de travar em retries
        const data = await this.request(candidateModel, payloadForModel, {
          maxRetries: hasMoreFallbacks ? 0 : Math.max(1, maxRetriesPerModel),
          initialDelay: 1200,
        });

        this._modelCooldownUntil.delete(candidateModel);
        return { data, model: candidateModel };
      } catch (error) {
        lastError = error;
        const msg = String(error?.message || '').toLowerCase();
        const isAuthError =
          error?.status === 401 ||
          error?.status === 403 ||
          msg.includes('api key') ||
          msg.includes('permission denied');
        const isOverloaded =
          error?.message === 'OVERLOADED' ||
          error?.status === 503 ||
          msg.includes('overloaded') ||
          msg.includes('unavailable');

        if (isOverloaded) {
          this._modelCooldownUntil.set(candidateModel, Date.now() + 45000);
        }

        console.warn(`[GeminiService] Modelo ${candidateModel} falhou (${error.message})`);

        // Não faz fallback se a chave de API for inválida
        if (isAuthError) {
          throw error;
        }
      }
    }

    throw lastError || new Error('Todos os modelos Gemini da cadeia falharam.');
  }

  /**
   * Gera texto selecionando inteligentemente o melhor modelo para a tarefa
   * com fallback automático em cadeia.
   */
  async generateText(prompt, options = {}) {
    const {
      maxOutputTokens = 4000,
      temperature = 0.7,
      taskType: requestedTaskType = 'general',
      useDecisionRouter = false,
    } = options;

    const selectedModel = normalizeSelectedModel(options.model || DEFAULT_MODEL);
    let effectiveTaskType = requestedTaskType;
    let routingSource = selectedModel === AUTO_MODEL_ID ? 'profile' : 'manual';

    // Em modo automático para tarefas livres/genéricas, classifica complexidade via gemini-decision-1
    if (
      selectedModel === AUTO_MODEL_ID &&
      (requestedTaskType === 'auto' || (requestedTaskType === 'general' && useDecisionRouter))
    ) {
      const routed = await this.classifyTaskComplexity(prompt, 'text');
      effectiveTaskType = routed.taskType;
      routingSource = routed.source;
    }

    const modelChain = resolveTextModelChain({
      model: selectedModel,
      taskType: effectiveTaskType,
    });

    await this.enforceRateLimit();

    const payload = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens,
        temperature,
      },
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
      ],
    };

    if (options.responseMimeType) {
      payload.generationConfig.responseMimeType = options.responseMimeType;
    }

    if (options.thinkingLevel) {
      payload.generationConfig.thinkingConfig = {
        thinkingLevel: options.thinkingLevel,
      };
    }

    const { data, model } = await this.executeWithModelChain(modelChain, payload, {
      taskType: effectiveTaskType,
      routingSource,
      maxRetriesPerModel: 1,
    });

    const text = this.extractTextFromCandidate(data);
    if (!text) {
      const parts = data?.candidates?.[0]?.content?.parts || [];
      console.warn(`[GeminiService] Resposta vazia de ${model}:`, JSON.stringify(parts).slice(0, 500));
      throw new Error('Resposta vazia da API');
    }

    return text;
  }

  /**
   * Responde ao chat (sessão Conversar com Drácker) mantendo histórico.
   * Em modo inteligente, usa gemini-decision-1 para escolher entre:
   * - gemini-3.5-flash-lite (respostas rápidas)
   * - gemini-3.8-flash (conversa equilibrada)
   * - gemini-4-hydrogen (planejamento pedagógico aprofundado e histórias)
   */
  async generateChatReply(history, systemInstruction = '', options = {}) {
    const {
      maxOutputTokens = 4000,
      temperature = 0.7,
    } = options;

    const selectedModel = normalizeSelectedModel(options.model || DEFAULT_MODEL);

    // Garante que o histórico termine em um turno de usuário (requisito Gemini 3.6 / 4)
    const sanitizedHistory = Array.isArray(history) ? [...history] : [];
    while (sanitizedHistory.length > 0 && sanitizedHistory[sanitizedHistory.length - 1]?.role === 'model') {
      sanitizedHistory.pop();
    }
    if (sanitizedHistory.length === 0) {
      throw new Error('Histórico sem mensagem do usuário.');
    }

    const lastUserMessage =
      sanitizedHistory[sanitizedHistory.length - 1]?.parts?.map((p) => p.text || '').join(' ') || '';

    let taskType = options.taskType || 'chat_balanced';
    let routingSource = selectedModel === AUTO_MODEL_ID ? 'profile' : 'manual';

    if (selectedModel === AUTO_MODEL_ID && !options.taskType) {
      const routed = await this.classifyTaskComplexity(lastUserMessage, 'chat');
      taskType = routed.taskType;
      routingSource = routed.source;
    }

    const modelChain = resolveTextModelChain({
      model: selectedModel,
      taskType,
    });

    await this.enforceRateLimit();

    const payload = {
      contents: sanitizedHistory,
      generationConfig: {
        maxOutputTokens,
        temperature,
      },
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
      ],
    };

    if (systemInstruction) {
      payload.systemInstruction = {
        parts: [{ text: systemInstruction }],
      };
    }

    const { data } = await this.executeWithModelChain(modelChain, payload, {
      taskType,
      routingSource,
      maxRetriesPerModel: 1,
    });

    const text = this.extractTextFromCandidate(data);
    if (!text) throw new Error('Resposta vazia da API no chat');
    return text;
  }

  /**
   * Gera áudio (TTS) escolhendo automaticamente entre:
   * - gemini-3.8-flash-tts (narração expressiva / textos longos)
   * - gemini-3.8-flash-lite-tts (respostas curtas e leitura instantânea)
   * Retorna base64 do áudio gerado.
   */
  async generateSpeech(text, options = {}) {
    const {
      voice = 'Aoede',
      model = null,
      quality = 'auto',
    } = options;

    const ttsChain = resolveTTSModelChain({ text, quality, model });

    const payload = {
      contents: [{ role: 'user', parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voice,
            },
          },
        },
      },
    };

    let lastError = null;
    for (const candidateModel of ttsChain) {
      try {
        this.reportStatus('tts', `Narrando com ${getModelDisplayName(candidateModel)}...`, {
          model: candidateModel,
        });
        const data = await this.request(candidateModel, payload, {
          maxRetries: 2,
          initialDelay: 1000,
          apiVersion: 'v1beta',
        });

        const audioPart = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
        const audioData = audioPart?.inlineData?.data;
        const mimeType = audioPart?.inlineData?.mimeType || 'audio/L16;rate=24000';

        if (audioData) {
          this.lastUsedModel = candidateModel;
          if (options.returnMeta) {
            return { audioData, mimeType, model: candidateModel };
          }
          return audioData;
        }
      } catch (err) {
        lastError = err;
        console.warn(`[GeminiService] TTS falhou em ${candidateModel}:`, err.message);
      }
    }

    throw lastError || new Error('Nenhum áudio recebido da API');
  }

  /**
   * Gera um ObjectURL pronto para reprodução em elemento <audio> usando os modelos TTS do Gemini.
   */
  async generateSpeechAudioUrl(text, options = {}) {
    const result = await this.generateSpeech(text, { ...options, returnMeta: true });
    const { audioData, mimeType, model } = result;

    if (mimeType && !mimeType.toLowerCase().includes('l16') && !mimeType.toLowerCase().includes('pcm')) {
      const binary = atob(audioData);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mimeType });
      return { url: URL.createObjectURL(blob), mimeType, model };
    }

    const rateMatch = String(mimeType || '').match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
    const url = this.pcmToWav(audioData, sampleRate);
    return { url, mimeType: 'audio/wav', model };
  }

  /**
   * Transcreve um arquivo ou Blob de áudio usando gemini-3.5-transcribe
   * com fallback automático para gemini-3.8-flash multimodal.
   */
  async transcribeAudio(audioInput, options = {}) {
    if (!this.apiKey) {
      throw new Error('Chave de API não informada.');
    }

    const {
      language = 'pt-BR',
      prompt = `Transcreva fielmente o áudio em ${language} com pontuação natural e clara. Retorne apenas a transcrição.`,
    } = options;

    let base64Data = '';
    let mimeType = options.mimeType || 'audio/webm';

    if (audioInput instanceof Blob) {
      base64Data = await blobToBase64(audioInput);
      mimeType = options.mimeType || audioInput.type || 'audio/webm';
    } else if (typeof audioInput === 'string') {
      base64Data = audioInput;
    } else if (audioInput && typeof audioInput === 'object' && audioInput.base64) {
      base64Data = audioInput.base64;
      mimeType = audioInput.mimeType || mimeType;
    } else {
      throw new Error('Entrada de áudio inválida para transcrição.');
    }

    // Remove parâmetros extras como ";codecs=opus" que alguns endpoints rejeitam no inlineData
    const cleanMime = String(mimeType).split(';')[0].trim() || 'audio/webm';

    const payload = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: cleanMime,
                data: base64Data,
              },
            },
          ],
        },
      ],
    };

    const transcribeChain = [GEMINI_MODELS.TRANSCRIBE_35, GEMINI_MODELS.FLASH_38];
    let lastError = null;

    for (const candidateModel of transcribeChain) {
      try {
        this.reportStatus('transcribe', `Transcrevendo com ${getModelDisplayName(candidateModel)}...`, {
          model: candidateModel,
        });

        const data = await this.request(candidateModel, payload, {
          maxRetries: 1,
          initialDelay: 1000,
          apiVersion: 'v1beta',
        });

        const text = this.extractTextFromCandidate(data).trim();
        if (text) {
          return { text, model: candidateModel };
        }
      } catch (err) {
        lastError = err;
        console.warn(`[GeminiService] Transcrição falhou em ${candidateModel}:`, err.message);
      }
    }

    throw lastError || new Error('Não foi possível transcrever o áudio.');
  }

  /**
   * Cria sessão bidirecional de conversa por voz em tempo real (gemini-4-live)
   */
  createLiveVoiceSession(options = {}) {
    return createLiveVoiceSession({
      apiKey: this.apiKey,
      ...options,
    });
  }

  /**
   * Cria sessão de tradução simultânea fala-para-fala (gemini-4-live-translate)
   */
  createLiveTranslateSession(options = {}) {
    return createLiveTranslateSession({
      apiKey: this.apiKey,
      ...options,
    });
  }

  /**
   * Cria sessão de transcrição ao vivo em tempo real (gemini-3.5-transcribe-live)
   */
  createLiveTranscriptionSession(options = {}) {
    return createLiveTranscriptionSession({
      apiKey: this.apiKey,
      ...options,
    });
  }

  /**
   * Gera palavra para o Jogo da Forca
   */
  /**
   * Gera lista de palavras para o Jogo da Forca (Lote de 10)
   */
  async generateHangmanWordsBatch(theme, details = '') {
    let contextPrompt = `O tema escolhido pelo usuário é: "${theme}".`;
    if (details && details.trim()) {
      contextPrompt += `\n    ATENÇÃO CRÍTICA: Baseie as palavras EXCLUSIVAMENTE ou fortemente neste contexto: "${details}". Não use palavras genéricas sobre o tema amplo.`;
    }

    const prompt = `Gere uma lista de exatamente 50 palavras secretas para um jogo de forca (hangman) em Português do Brasil.
    ${contextPrompt}
    
    REGRAS OBRIGATÓRIAS:
    1. Responda APENAS com um array JSON de strings. Exemplo: ["PALAVRA1", "PALAVRA2", ...]
    2. Nenhuma explicação ou texto fora do JSON.
    3. As palavras devem ser variadas em dificuldade (algumas fáceis, outras difíceis).
    4. Remova acentos, mas mantenha Ç se houver.
    5. Tudo em MAIÚSCULAS.
    6. Evite palavras compostas, mas se necessário use hífen.
    7. NÃO inclua palavras técnicas como "JSON", "CODE", "DATA", "STRING", "ARRAY".
    
    Gere 50 palavras para garantir que eu tenha um bom pool para o jogo.`;

    try {
      const text = await this.generateText(prompt, {
        temperature: 0.9,
        maxOutputTokens: 2000,
        taskType: 'hangman_words',
      }); // More tokens for more words
      console.log("Gemini Hangman Raw Response:", text); // Debug log

      let words = [];

      // 1. Tenta extrair JSON explícito
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        try {
          words = JSON.parse(jsonMatch[0]);
        } catch (e) { console.warn("Falha no JSON parse, tentando fallback regex..."); }
      }

      // 2. Fallback: Se não conseguiu JSON ou não veio JSON, busca palavras brutas
      if (!Array.isArray(words) || words.length === 0) {
        // Regex para pegar palavras em maiúsculo (pelo menos 3 letras)
        const matchAll = text.toUpperCase().match(/[A-ZÁÀÂÃÉÈÊÍÏÓÒÔÕÖÚÙÛÇ]{3,}/g);
        if (matchAll) {
          words = matchAll;
        }
      }

      if (!words || words.length === 0) throw new Error("A IA não retornou palavras válidas.");

      // Limpeza final 
      let cleanWords = words
        .map(w => w.trim().toUpperCase().replace(/[^A-ZÇ\- ]/g, '')) // Remove acentos
        .filter(w => w.length >= 3 && !['JSON', 'ARRAY', 'LISTA', 'STRING', 'CODE', 'JAVASCRIPT', 'DATA', 'EXEMPLO'].includes(w)); // Remove lixo técnico

      // Remove duplicatas
      cleanWords = [...new Set(cleanWords)];

      // GARANTIA MÍNIMA
      // Completamos se tiver poucas para garantir a jogabilidade (min 10)
      if (cleanWords.length < 10) {
        console.warn(`A IA retornou apenas ${cleanWords.length} palavras validas. Completando...`);
        const backups = ["DESAFIO", "CORAGEM", "AMIZADE", "SABEDORIA", "AVENTURA", "HISTORIA", "EXPLORAR", "MISTERIO", "LEGENDA", "HEROI"];
        let i = 0;
        while (cleanWords.length < 10) {
          const backup = backups[i % backups.length];
          if (!cleanWords.includes(backup)) {
            cleanWords.push(backup);
          }
          i++;
        }
      }

      // Retorna TODAS as palavras (o componente gerencia o pool)
      return cleanWords;

    } catch (e) {
      console.error("Erro ao gerar lote de palavras da forca:", e);
      // Propaga o erro real para aparecer na UI (ajuda no debug)
      throw new Error(`Falha: ${e.message}`);
    }
  }

  /**
   * Gera dica para o Jogo da Forca
   */
  async generateHangmanHint(word, theme) {
    const prompt = `Estou jogando forca. A palavra secreta é "${word}" e o tema é "${theme}".
    Dê uma dica curta, sutil e divertida para me ajudar a adivinhar.
    IMPORTANTE:
    - NÃO diga a palavra.
    - NÃO diga quais letras a palavra tem.
    - A dica deve ser em Português.
    - Máximo 15 palavras.`;

    try {
      const text = await this.generateText(prompt, {
        temperature: 0.8,
        maxOutputTokens: 100,
        taskType: 'hangman_hint',
      });
      return text.trim();
    } catch (e) {
      console.error("Erro ao gerar dica da forca:", e);
      return "A IA está pensando, mas ficou sem palavras...";
    }
  }

  /**
   * Gera conteúdo para o jogo de ligar pontos (Liga Pontos)
   * Retorna array de objetos com id, text, emoji e color
   */
  async generateConnectDots(topic, details = '') {
    const prompt = `
      Você é um assistente pedagógico inteligente.
      Sua tarefa é gerar 7 pares de correspondência baseados no tema: "${topic}".
      ${details ? `\nATENÇÃO CRÍTICA: Os pares DEVEM SER baseados EXCLUSIVAMENTE ou fortemente neste contexto/detalhe: "${details}". Não faça perguntas genéricas sobre o tema.\n` : ''}
      
      DIRETRIZES PARA O CONTEÚDO:
      1. COESÃO LÓGICA E PADRONIZAÇÃO (CRÍTICO): Todos os pares devem seguir estritamente o mesmo padrão de raciocínio. Não misture tipos de associações. Por exemplo, se o tema for "Animais", escolha apenas UM tipo de relação (ex: Animal -> Onde vive, OU Animal -> O que come) e mantenha essa mesma lógica para os 7 pares. A atividade precisa fazer sentido como um conjunto coeso.
      2. Para o campo 'text': Crie o primeiro lado do par (Pergunta, Termo ou Conceito). Seja direto e claro (máximo 4-5 palavras).
      3. Para o campo 'emoji' (que será a RESPOSTA correspondente):
         - GERE UMA RESPOSTA CURTA (Texto/Número) SEGUIDA DE UM EMOJI ILUSTRATIVO.
         - Formato: "Resposta [Emoji]"
         - O objetivo é ajudar a associação visual.
         - Ex: Tema "Capitais": Pergunta "França", Resposta "Paris 🗼".
         - Ex: Tema "Matemática": Pergunta "5 x 5", Resposta "25 🔢".
         - Ex: Tema "Inglês": Pergunta "Azul", Resposta "Blue 🔵".

      CRITÉRIO CRÍTICO DE UNICIDADE E ANTI-AMBIGUIDADE:
      - NUNCA repita perguntas (campo 'text').
      - NUNCA repita respostas (campo 'emoji').
      - NÃO gere perguntas parecidas ou respostas que possam se sobrepor. Cada pergunta deve ter UMA e SOMENTE UMA resposta possível e óbvia no conjunto, sem gerar dupla interpretação.
      - EVITE ESTRITAMENTE o uso de sinônimos ou conceitos idênticos com nomes diferentes (Ex: não use "Soma" e "Adição", "Produto" e "Multiplicação", "Cachorro" e "Cão" na mesma atividade). Termos muito próximos confundem o aluno e geram ambiguidade.
      - Cada par deve ser TOTALMENTE DISTINTO dos outros, mas mantendo a mesma coesão lógica definida na regra 1.
      
      IMPORTANTE:
      - Gere EXATAMENTE 7 pares.
      - As cores devem ser variadas entre: 'bg-blue-100 border-blue-400', 'bg-green-100 border-green-400', 'bg-red-100 border-red-400', 'bg-yellow-100 border-yellow-400', 'bg-purple-100 border-purple-400', 'bg-orange-100 border-orange-400', 'bg-cyan-100 border-cyan-400', 'bg-pink-100 border-pink-400'.
      
      Retorne APENAS um array JSON puro (na raiz, sem encapsular em objetos). Sem markdown.
      Estrutura:
      [
        { "id": 1, "text": "Pergunta", "emoji": "Resposta 💡", "color": "bg-blue-100 border-blue-400" }
      ]
    `;

    try {
      const text = await this.generateText(prompt, {
        temperature: 0.8,
        responseMimeType: "application/json",
        taskType: 'connect_dots',
      });

      // Use centralized safe parser
      const parsed = safeJSONParse(text);

      let data = parsed;
      // Caso a IA tenha retornado um objeto como { "pares": [...] } em vez do array direto
      if (parsed && !Array.isArray(parsed)) {
        const values = Object.values(parsed);
        const arrayValue = values.find(v => Array.isArray(v));
        if (arrayValue) data = arrayValue;
      }

      if (!Array.isArray(data)) throw new Error("Formato inválido recebido da IA");

      // Garante IDs e estrutura
      return data.map((item, index) => ({
        id: index + 1,
        text: item.text,
        emoji: item.emoji,
        color: item.color || 'bg-slate-100 border-slate-400'
      }));
    } catch (e) {
      console.error("Erro ao gerar Liga Pontos:", e);
      throw new Error("Falha ao criar jogo. Tente novamente.");
    }
  }

  /**
   * Gera a História Completa do Livro-Jogo (Abertura + Etapas + Finais)
   */
  async generateFullRPG(topic, details, teams = [], questionType = 'essay', options = {}) {
    const {
      universe = 'forest',
      customLore = '',
      stageCount = 4
    } = options;

    let universeDescription = '';
    if (universe === 'forest') {
      universeDescription = `
      UNIVERSO: Floresta Encantada e Natureza Mística.
      PERSONAGENS:
      - Drácker: Um dragãozinho marrom, detetive da natureza, amigável, curioso e muito inteligente.
      - Amigos da Floresta: Coruja sábia, Raposa esperta, Esquilo veloz, Coelho saltitante, Castor engenhoso (chame-os pelas espécies ou papéis na floresta).
      AMBIENTAÇÃO: Bosques mágicos, clareiras secretas, riachos cristalinos e mistérios da fauna/flora.
      `;
    } else if (universe === 'space') {
      universeDescription = `
      UNIVERSO: Odisséia Espacial e Exploradores Cósmicos.
      PERSONAGENS:
      - Drácker: Capitão Drácker, um dragãozinho astronauta corajoso e líder da nave de exploração.
      - Aliados Espaciais: Robô assistente R-Byte, Estrela guia brilhante, Cientista cósmico.
      AMBIENTAÇÃO: Estações espaciais orbitais, constelações brilhantes, nebulosas e luas misteriosas.
      `;
    } else if (universe === 'medieval') {
      universeDescription = `
      UNIVERSO: Reino dos Feiticeiros, Castelos e Masmorras Mágicas.
      PERSONAGENS:
      - Drácker: Jovem Mago Dragão, guardião do fogo da sabedoria e feitiços de proteção.
      - Aliados: Guardião do Castelo, Fada luminosa, Alquimista do reino.
      AMBIENTAÇÃO: Torres antigas, castelos encantados, bibliotecas secretas e pergaminhos mágicos.
      `;
    } else if (universe === 'ocean') {
      universeDescription = `
      UNIVERSO: Expedição Submarina e Cidades dos Corais.
      PERSONAGENS:
      - Drácker: Drácker Mergulhador das Profundezas com sua bolha/escafandro mágico.
      - Aliados Aquáticos: Golfinho mensageiro, Tartaruga marinha centenária, Cavalo-marinho sábio.
      AMBIENTAÇÃO: Cidades de corais coloridos, cavernas marinhas bioluminescentes e baús submersos de mistério.
      `;
    } else {
      universeDescription = `
      UNIVERSO E TEMA ESPECÍFICO: ${customLore || 'Aventura Fantástica Educativa Adaptada ao Tema'}.
      PERSONAGENS: Drácker (mentor, guia curioso e conselheiro da turma) e companheiros temáticos adequados ao enredo.
      `;
    }

    const safeStages = Math.max(2, Math.min(8, Number(stageCount) || 4));
    const isIndividualMode = Boolean(options.isIndividual || options.participationMode === 'class_students');
    const safeTeams = Array.isArray(teams) && teams.length > 0 ? teams : [{ name: 'Equipe 1' }, { name: 'Equipe 2' }];

    const normalizeRPGData = (raw) => {
      if (!raw) return null;
      let obj = raw;
      if (typeof obj === 'string') {
        try { obj = JSON.parse(obj); } catch (e) { return null; }
      }
      if (typeof obj !== 'object') return null;

      // Desembrulha caso venha aninhado em { rpg: ... } ou { aventura: ... } ou { data: ... }
      if (obj.rpg && typeof obj.rpg === 'object') obj = obj.rpg;
      else if (obj.aventura && typeof obj.aventura === 'object') obj = obj.aventura;
      else if (obj.livro_jogo && typeof obj.livro_jogo === 'object') obj = obj.livro_jogo;
      else if (obj.game && typeof obj.game === 'object') obj = obj.game;
      else if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data) && (obj.data.etapas || obj.data.capitulos)) obj = obj.data;

      const rawEtapas = Array.isArray(obj) 
        ? obj 
        : (obj.etapas || obj.capitulos || obj.rounds || obj.stages || obj.fases || obj.scenes || []);
      
      if (!Array.isArray(rawEtapas) || rawEtapas.length === 0) return null;

      // Garante que existam exatamente safeStages etapas
      const allEtapas = [...rawEtapas];
      for (let s = allEtapas.length + 1; s <= safeStages; s++) {
        allEtapas.push({
          round: s,
          titulo_capitulo: s === safeStages ? `Capítulo ${s}: A Revelação Final` : `Capítulo ${s}: A Investigação Continua`,
          local_cena: `Cenário da Etapa ${s}`,
          item_recompensa: `Relíquia do Conhecimento ${s}`,
          narrativa_avanco: `A equipe avança determinada para a etapa ${s} da investigação de ${topic}!`,
          enigmas: []
        });
      }

      const normalizedEtapas = allEtapas.slice(0, safeStages).map((etapa, idx) => {
        const roundNum = Number(etapa.round) || (idx + 1);
        const rawEnigmas = etapa.enigmas || etapa.desafios || etapa.questions || etapa.missoes || [];

        let normalizedEnigmas = [];
        if (isIndividualMode) {
          const firstEnigma = rawEnigmas[0] || {};
          let options = Array.isArray(firstEnigma.options) ? firstEnigma.options : (Array.isArray(firstEnigma.alternativas) ? firstEnigma.alternativas : []);
          if (questionType === 'multiple_choice' && (!options || options.length < 2)) {
            options = ['A) Opção 1', 'B) Opção 2', 'C) Opção 3', 'D) Opção 4'];
          }
          normalizedEnigmas = [{
            team: 'Missão Individual no Caderno',
            question: firstEnigma.question || firstEnigma.pergunta || firstEnigma.desafio || `Atenção, bravos exploradores! Em seus cadernos de aula, resolvam o desafio do capítulo ${roundNum} sobre ${topic}.`,
            options: options,
            correct_answer: firstEnigma.correct_answer || firstEnigma.resposta_correta || firstEnigma.gabarito || 'Conferência visual no caderno.',
            dica_dracker: firstEnigma.dica_dracker || firstEnigma.dica || 'Revisem com cuidado os cálculos e raciocínios!'
          }];
        } else {
          // Garante OBRIGATORIAMENTE 1 enigma para CADA equipe cadastrada na partida
          normalizedEnigmas = safeTeams.map((team, tIdx) => {
            const teamName = team.name || `Equipe ${tIdx + 1}`;
            const matched = rawEnigmas.find(e => 
              (e.team && String(e.team).toLowerCase().includes(teamName.toLowerCase())) ||
              (e.question && String(e.question).toLowerCase().includes(teamName.toLowerCase()))
            ) || rawEnigmas[tIdx] || rawEnigmas[tIdx % Math.max(1, rawEnigmas.length)] || {};

            let questionText = matched.question || matched.pergunta || matched.desafio || '';
            if (!questionText) {
              questionText = `Atenção, ${teamName}! Investiguem a cena e resolvam o desafio do capítulo ${roundNum} sobre ${topic}.`;
            } else if (!questionText.toLowerCase().includes(teamName.toLowerCase())) {
              questionText = `Atenção, ${teamName}! ${questionText}`;
            }

            let options = Array.isArray(matched.options) ? matched.options : (Array.isArray(matched.alternativas) ? matched.alternativas : []);
            if (questionType === 'multiple_choice' && (!options || options.length < 2)) {
              options = ['A) Alternativa 1', 'B) Alternativa 2', 'C) Alternativa 3', 'D) Alternativa 4'];
            }

            return {
              team: teamName,
              question: questionText,
              options: options,
              correct_answer: matched.correct_answer || matched.resposta_correta || matched.gabarito || `Conferência visual com o professor para a equipe ${teamName}.`,
              dica_dracker: matched.dica_dracker || matched.dica || 'Trabalhem em equipe para desvendar o enigma!'
            };
          });
        }

        return {
          round: roundNum,
          titulo_capitulo: etapa.titulo_capitulo || etapa.title || etapa.nome || (roundNum === 1 ? 'O Início do Mistério' : `Capítulo ${roundNum}: A Investigação`),
          local_cena: etapa.local_cena || etapa.cenario || etapa.local || 'Cenário da Missão',
          item_recompensa: etapa.item_recompensa || etapa.recompensa || 'Artefato do Conhecimento',
          narrativa_avanco: etapa.narrativa_avanco || etapa.historia || etapa.narrativa || `A expedição avança para o Capítulo ${roundNum}...`,
          enigmas: normalizedEnigmas
        };
      });

      return {
        titulo_aventura: obj.titulo_aventura || obj.title || `Aventura: ${topic}`,
        historia_abertura: obj.historia_abertura || obj.intro || normalizedEtapas[0]?.narrativa_avanco || `Bem-vindos à grande expedição de ${topic}!`,
        etapas: normalizedEtapas,
        revelacao_final: obj.revelacao_final || obj.historia_final || obj.final_revelation || '',
        reforco_pedagogico: obj.reforco_pedagogico || obj.dica_geral || 'O segredo da investigação é a atenção aos conceitos fundamentais e a colaboração!',
        finais: obj.finais || {
          vitoria_epica: 'Parabéns a todos! O mistério foi completamente desvendado com maestria!',
          vitoria_com_ajuda: 'Excelente esforço da turma! A jornada fortaleceu o aprendizado e a união de todos.'
        }
      };
    };

    const prompt = `
      Você é o mestre de um RPG Educacional Investigativo infantil/juvenil de alto nível.
      O TEMA da aula é: "${topic}". O CONTEXTO é: "${details}".
      O formato das perguntas deve ser: ${questionType === 'multiple_choice' ? 'Múltipla Escolha (com 4 alternativas A, B, C, D e a resposta certa)' : 'Dissertativa (pergunta aberta e a resposta esperada)'}.
      
      ${isIndividualMode ? `
      MODO DE JOGO: JORNADA INDIVIDUAL NO CADERNO ESCOLAR.
      Os alunos realizarão as atividades individualmente em seus cadernos de aula!
      Portanto, para CADA etapa (round 1 até ${safeStages}), crie UMA MISSÃO INVESTIGATIVA CENTRAL PARA O CADERNO que toda a turma deva copiar, resolver, calcular ou responder no caderno escolar.
      No array "enigmas" de cada etapa, retorne 1 enigma com "team": "Missão Individual no Caderno".
      ` : `
      EQUIPES/HERÓIS NA PARTIDA (${safeTeams.length} equipes): ${safeTeams.map(t => t.name).join(', ')}.
      Para CADA etapa (do capítulo 1 até o capítulo ${safeStages}), você DEVE OBRIGATORIAMENTE gerar ${safeTeams.length} enigmas em "enigmas" (exatamente 1 enigma para CADA equipe: ${safeTeams.map(t => `"${t.name}"`).join(', ')}).
      NUNCA omita perguntas de nenhuma equipe na etapa final nem em nenhuma outra!
      `}
      
      ${universeDescription}

      CRIE A HISTÓRIA COMPLETA DO JOGO (COM INÍCIO, MEIO E FIM).
      O jogo deve ter EXATAMENTE ${safeStages} ETAPAS (rounds/capítulos numerados de 1 a ${safeStages}).
      A história deve evoluir gradativamente até a grande revelação no final (etapa ${safeStages}).
      - Escreva "revelacao_final" como uma história de 5 a 7 frases que conecte explicitamente a abertura, os acontecimentos dos capítulos, os locais, os enigmas/conceitos e as relíquias conquistadas. Explique como cada pista levou à seguinte e revele a causa ou solução do mistério sem contradizer os capítulos.
      
      MUITO IMPORTANTE: O JOGO PRECISA SER ÁGIL, EMOCIONANTE E DIRETO AO PONTO!
      - A "historia_abertura" (round 1) deve ter NO MÁXIMO 3 a 4 frases cativantes.
      - As "narrativa_avanco" (rounds 2 até ${safeStages}) devem ter NO MÁXIMO 2 frases cada.
      - As perguntas devem ser claras e desafiadoras sobre ${topic}.
      - Os gabaritos ("correct_answer") devem ser concisos e diretos com a resposta e breve resolução.
      - O "reforco_pedagogico" deve ter NO MÁXIMO 2 a 3 frases explicativas do Drácker.
      - Os finais devem ter NO MÁXIMO 3 frases.
      
      ESTRUTURA DA RESPOSTA (JSON PURO, SEM MARKDOWN):
      {
        "titulo_aventura": "Título épico e cativante da expedição",
        "historia_abertura": "A introdução épica da história detalhando o mistério...",
        "revelacao_final": "História final que reúne as pistas, enigmas e relíquias de todos os capítulos e revela como o mistério foi resolvido...",
        "etapas": [
          {
            "round": 1,
            "titulo_capitulo": "Nome do capítulo",
            "local_cena": "Nome do local",
            "item_recompensa": "Nome do artefato mágico",
            "narrativa_avanco": "O desenvolvimento da cena...",
            "enigmas": [
              ${isIndividualMode ? `{
                "team": "Missão Individual no Caderno",
                "question": "Pergunta para a turma resolver no caderno sobre ${topic}...",
                "options": ${questionType === 'multiple_choice' ? '["A) ...", "B) ...", "C) ...", "D) ..."]' : '[]'},
                "correct_answer": "Resposta correta e resolução",
                "dica_dracker": "Uma pista pedagógica do Drácker"
              }` : safeTeams.map(t => `{
                "team": "${t.name}",
                "question": "Atenção, ${t.name}! Pergunta sobre ${topic}...",
                "options": ${questionType === 'multiple_choice' ? '["A) ...", "B) ...", "C) ...", "D) ..."]' : '[]'},
                "correct_answer": "Resposta correta e resolução",
                "dica_dracker": "Uma pista pedagógica do Drácker"
              }`).join(',\n              ')}
            ]
          }
        ],
        "reforco_pedagogico": "Dica pedagógica explicativa do Drácker.",
        "finais": {
          "vitoria_epica": "Narrativa triunfante.",
          "vitoria_com_ajuda": "Narrativa de superação."
        }
      }
    `;

    try {
      const text = await this.generateText(prompt, {
        model: options.model,
        taskType: 'rpg_full',
        temperature: 0.7,
        responseMimeType: "application/json",
        maxOutputTokens: 8192,
      });
      const parsed = safeJSONParse(text);
      const normalized = normalizeRPGData(parsed);
      if (normalized && normalized.etapas && normalized.etapas.length > 0) {
        return normalized;
      }
    } catch (primaryErr) {
      console.warn("Tentativa 1 do RPG falhou, tentando fallback simplificado:", primaryErr);
    }

    // Fallback de contingência caso a primeira tentativa falhe
    try {
      const fallbackPrompt = `
        Gere um JSON com uma aventura RPG educacional completa sobre o tema "${topic}".
        Contexto: "${details}".
        Gere entre 3 e ${safeStages} etapas no formato JSON:
        {
          "titulo_aventura": "Título da Aventura",
          "historia_abertura": "História inicial em 3 frases",
          "revelacao_final": "Desfecho que conecta a abertura, capítulos, enigmas, conceitos e relíquias, revelando o mistério",
          "etapas": [
            {
              "round": 1,
              "titulo_capitulo": "Capítulo 1",
              "local_cena": "Local da Aventura",
              "item_recompensa": "Recompensa",
              "narrativa_avanco": "História deste capítulo",
              "enigmas": [
                {
                  "team": "${isIndividualMode ? 'Missão Individual no Caderno' : (safeTeams[0]?.name || 'Equipe 1')}",
                  "question": "Desafio pedagógico sobre ${topic}",
                  "options": ${questionType === 'multiple_choice' ? '["A) ...", "B) ...", "C) ...", "D) ..."]' : '[]'},
                  "correct_answer": "Resposta correta e explicação",
                  "dica_dracker": "Dica pedagógica"
                }
              ]
            }
          ],
          "reforco_pedagogico": "Dica explicativa do tema",
          "finais": {
            "vitoria_epica": "Final vitorioso",
            "vitoria_com_ajuda": "Final com superação"
          }
        }
      `;
      const fallbackText = await this.generateText(fallbackPrompt, {
        model: options.model,
        taskType: 'rpg_full',
        temperature: 0.7,
        responseMimeType: "application/json",
        maxOutputTokens: 4096,
      });
      const fallbackParsed = safeJSONParse(fallbackText);
      const fallbackNormalized = normalizeRPGData(fallbackParsed);
      if (fallbackNormalized && fallbackNormalized.etapas && fallbackNormalized.etapas.length > 0) {
        return fallbackNormalized;
      }
    } catch (fallbackErr) {
      console.warn("Tentativa 2 do RPG falhou, gerando template estruturado de contingência:", fallbackErr);
    }

    // Template de contingência instantâneo para garantir que o professor NUNCA seja bloqueado
    const emergencyStages = [];
    for (let s = 1; s <= safeStages; s++) {
      const enigmas = isIndividualMode
        ? [{
            team: 'Missão Individual no Caderno',
            question: `Atenção, bravos exploradores! Em seus cadernos de aula, resolvam a etapa ${s} do desafio sobre ${topic}.`,
            options: questionType === 'multiple_choice' ? ['A) Opção 1', 'B) Opção 2', 'C) Opção 3', 'D) Opção 4'] : [],
            correct_answer: `Resolução pedagógica da etapa ${s} sobre ${topic}.`,
            dica_dracker: `Lembrem-se dos conceitos fundamentais de ${topic} e revisem seus cálculos!`
          }]
        : safeTeams.map((team, tIdx) => ({
            team: team.name || `Equipe ${tIdx + 1}`,
            question: `Atenção, ${team.name || `Equipe ${tIdx + 1}`}! Investiguem o mistério e resolvam o desafio da etapa ${s} sobre ${topic}.`,
            options: questionType === 'multiple_choice' ? ['A) Opção 1', 'B) Opção 2', 'C) Opção 3', 'D) Opção 4'] : [],
            correct_answer: `Gabarito e resolução esperada para a equipe ${team.name}.`,
            dica_dracker: `Trabalhem juntos e analisem as pistas de ${topic}!`
          }));

      emergencyStages.push({
        round: s,
        titulo_capitulo: s === 1 ? 'O Início do Mistério' : `Capítulo ${s}: O Enigma de ${topic}`,
        local_cena: s === 1 ? 'Ponto de Partida' : `Cenário de Investigação ${s}`,
        item_recompensa: `Relíquia do Conhecimento ${s}`,
        narrativa_avanco: `O Drácker e os exploradores avançam com coragem na investigação de ${topic}!`,
        enigmas
      });
    }

    return {
      titulo_aventura: `Expedição Drácker: ${topic}`,
      historia_abertura: `Uma fascinante jornada de descobertas e mistérios começa agora para desvendar todos os segredos de ${topic}!`,
      etapas: emergencyStages,
      reforco_pedagogico: `O Mestre Drácker lembra: em ${topic}, a atenção aos detalhes e o trabalho em equipe são as chaves da vitória!`,
      finais: {
        vitoria_epica: `Vitória espetacular! Todos os enigmas de ${topic} foram desvendados com brilhantismo!`,
        vitoria_com_ajuda: `Missão cumprida com muito esforço e aprendizado conjunto sobre ${topic}!`
      }
    };
  }

  /**
   * Converte dados PCM base64 para formato WAV
   */
  pcmToWav(base64PCM, sampleRate = 24000) {
    const writeString = (view, offset, string) => {
      for (let i = 0; i < string.length; i++) {
        view.setUint8(offset + i, string.charCodeAt(i));
      }
    };

    const binaryString = atob(base64PCM);
    const len = binaryString.length;
    const buffer = new ArrayBuffer(len);
    const view = new Uint8Array(buffer);

    for (let i = 0; i < len; i++) {
      view[i] = binaryString.charCodeAt(i);
    }

    const wavHeader = new ArrayBuffer(44);
    const headerView = new DataView(wavHeader);

    writeString(headerView, 0, 'RIFF');
    headerView.setUint32(4, 36 + len, true);
    writeString(headerView, 8, 'WAVE');
    writeString(headerView, 12, 'fmt ');
    headerView.setUint32(16, 16, true);
    headerView.setUint16(20, 1, true);
    headerView.setUint16(22, 1, true);
    headerView.setUint32(24, sampleRate, true);
    headerView.setUint32(28, sampleRate * 2, true);
    headerView.setUint16(32, 2, true);
    headerView.setUint16(34, 16, true);
    writeString(headerView, 36, 'data');
    headerView.setUint32(40, len, true);

    const wavBlob = new Blob([headerView, view], { type: 'audio/wav' });
    return URL.createObjectURL(wavBlob);
  }

  /**
   * Limpa texto para fala (remove LaTeX e formatação)
   */
  cleanTextForSpeech(text) {
    return text
      .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1 dividido por $2')
      .replace(/\\sqrt\{([^}]+)\}/g, 'raiz quadrada de $1')
      .replace(/\^(\d+)/g, ' elevado a $1')
      .replace(/_(\d+)/g, ' índice $1')
      .replace(/\\times/g, ' vezes ')
      .replace(/\\div/g, ' dividido por ')
      .replace(/\$/g, '')
      .replace(/\\/g, '')
      .replace(/(\d+)\.(\d+)/g, '$1,$2') // Standardize decimals (1.5 -> 1,5)
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Gera perguntas para a Roleta Pedagógica baseadas em um tema e lista de nomes
   */
  async generateRouletteQuestions(topic, namesText, lessonDetails, difficultyLabel = 'Média', options = {}) {
    const namesList = namesText.split('\n').map(n => n.trim()).filter(n => n);
    if (namesList.length === 0) return [];
    
    // Gera exatamente 20 perguntas pedagógicas ricas para a roleta
    const qty = 20;

    const prompt = `Você é um assistente pedagógico especializado em gamificação escolar.
Tema: ${topic}
Contexto Adicional da Aula: ${lessonDetails || 'Nenhum contexto extra fornecido.'}
Nível Geral Recomendado: ${difficultyLabel}

Crie exatamente ${qty} perguntas únicas, engajadoras e formativas sobre o tema para usar em uma roleta gamificada de sala de aula.
Distribua as ${qty} perguntas com VARIAÇÃO DE DIFICULDADE clara entre:
- 7 perguntas de nível Fácil (conceitos diretos, identificação e definições fundamentais)
- 7 perguntas de nível Médio (aplicação prática, raciocínio, relações e causas)
- 6 perguntas de nível Difícil (desafios, análise crítica, deduções e conexões interdisciplinares)

Retorne APENAS um JSON válido no formato de array com 20 objetos. Cada objeto deve ter:
- 'question': a pergunta em si, formulada de modo claro e instigante.
- 'answer': a resposta esperada/gabarito de forma concisa e correta.
- 'difficulty': exatamente uma das opções: "Fácil", "Média" ou "Difícil".

Exemplo de retorno esperado:
[
  {
    "question": "Qual é a definição básica desse conceito?",
    "answer": "É a capacidade de realizar trabalho...",
    "difficulty": "Fácil"
  },
  {
    "question": "Como podemos aplicar essa fórmula em uma situação cotidiana?",
    "answer": "Calculando a velocidade média...",
    "difficulty": "Média"
  },
  {
    "question": "Qual seria a consequência a longo prazo se essa variável fosse alterada?",
    "answer": "O sistema entraria em colapso devido a...",
    "difficulty": "Difícil"
  }
]

IMPORTANTE: Retorne APENAS o JSON (array de 20 objetos), sem markdown (\`\`\`json) ou explicações adicionais.`;

    try {
      const text = await this.generateText(prompt, {
        model: options.model,
        taskType: 'roulette_questions',
        responseMimeType: "application/json",
        maxOutputTokens: 8192,
        temperature: 0.8
      });
      const jsonStr = text.replace(/```json/gi, '').replace(/```/g, '').trim();
      let questions = JSON.parse(jsonStr);
      
      if (!Array.isArray(questions) || questions.length === 0) {
          throw new Error("Formato de perguntas inválido retornado pela IA");
      }

      // Embaralha as perguntas para misturar as dificuldades na roleta
      shuffleInPlace(questions);

      // Retorna a lista completa das 20 perguntas geradas com dificuldade e ID
      return questions.map((qObj, idx) => {
        // Suporte a compatibilidade (caso a IA retorne array de strings)
        if (typeof qObj === 'string') {
            qObj = { question: qObj, answer: '', difficulty: 'Média' };
        }

        // Formata decimais para o padrão brasileiro (ex: 1.5 -> 1,5)
        let questionText = (qObj.question || '').replace(/(\d+)\.(\d+)/g, '$1,$2');
        let answerText = (qObj.answer || '').replace(/(\d+)\.(\d+)/g, '$1,$2');
        let difficulty = qObj.difficulty || (idx % 3 === 0 ? 'Fácil' : idx % 3 === 1 ? 'Média' : 'Difícil');
        let assignedName = namesList.length > 0 ? namesList[idx % namesList.length] : '';

        return {
          id: Date.now().toString() + '-' + idx,
          name: assignedName,
          question: questionText,
          answer: answerText,
          difficulty: difficulty,
          active: true
        };
      });
    } catch (err) {
      console.error("[GeminiService] Erro ao gerar perguntas da roleta:", err);
      throw err;
    }
  }

  /**
   * Divide texto em chunks para processamento
   */
  sliceIntoChunks(text, maxLen = 500) {
    if (!text?.trim()) return [];

    const paras = text.split(/\n\n+/);
    const chunks = [];

    for (const p of paras) {
      if (p.length <= maxLen) {
        chunks.push(p);
        continue;
      }

      const sentences = p.split(/([.!?]+\s)/);
      let buf = '';

      for (let i = 0; i < sentences.length; i++) {
        buf += sentences[i] || '';
        if (buf.length >= maxLen) {
          chunks.push(buf.trim());
          buf = '';
        }
      }

      if (buf.trim()) chunks.push(buf.trim());
    }

    return chunks.length ? chunks : (text ? [text.slice(0, maxLen)] : []);
  }

  /**
   * Extrai e sanitiza um SVG completo (ou repara fechamento caso tenha sido truncado).
   */
  extractAndRepairSVG(rawText, dims = { w: 400, h: 300 }) {
    const cleaned = String(rawText || '')
      .replace(/```(?:svg|xml|html)?/gi, '')
      .replace(/```/g, '')
      .trim();

    let svgCode = '';
    const completeMatch = cleaned.match(/<svg[\s\S]*?<\/svg>/i);
    if (completeMatch) {
      svgCode = completeMatch[0];
    } else {
      const startIdx = cleaned.search(/<svg\b/i);
      if (startIdx === -1) return null;

      let partial = cleaned.slice(startIdx);
      // Remove qualquer tag incompleta cortada no final
      const lastCloseBracket = partial.lastIndexOf('>');
      if (lastCloseBracket === -1) return null;
      partial = partial.slice(0, lastCloseBracket + 1);

      // Fecha blocos <defs> ou <g> abertos antes de encerrar </svg>
      const openDefs = (partial.match(/<defs\b[^>]*>/gi) || []).length;
      const closeDefs = (partial.match(/<\/defs>/gi) || []).length;
      for (let i = 0; i < Math.max(0, openDefs - closeDefs); i++) {
        partial += '</defs>';
      }

      const openG = (partial.match(/<g\b[^>]*>/gi) || []).length;
      const closeG = (partial.match(/<\/g>/gi) || []).length;
      for (let i = 0; i < Math.max(0, openG - closeG); i++) {
        partial += '</g>';
      }

      svgCode = `${partial}</svg>`;
    }

    // Garante que há pelo menos algum elemento visual desenhado
    if (!/<(path|circle|ellipse|rect|polygon|polyline|line)\b/i.test(svgCode)) {
      return null;
    }

    svgCode = svgCode
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '');

    if (!/xmlns=/.test(svgCode)) {
      svgCode = svgCode.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    if (!/viewBox=/i.test(svgCode)) {
      svgCode = svgCode.replace(/<svg\b/i, `<svg viewBox="0 0 ${dims.w} ${dims.h}"`);
    }

    return svgCode;
  }

  /**
   * Gera ilustração vetorial SVG detalhada usando modelos de texto Gemini (100% Free Tier).
   * Usa gemini-3.8-flash com maxOutputTokens amplo para não truncar em MAX_TOKENS.
   */
  async generateVectorIllustrationSVG(prompt, options = {}) {
    const {
      isColoringPage = false,
      aspectRatio = '4:3',
    } = options;

    const dims =
      aspectRatio === '1:1'
        ? { w: 400, h: 400 }
        : aspectRatio === '16:9'
          ? { w: 480, h: 270 }
          : { w: 400, h: 300 };

    const styleDirective = isColoringPage
      ? `ESTILO: Desenho infantil para colorir em PRETO E BRANCO (line art limpo).
- Fundo branco (#FFFFFF).
- Apenas contornos pretos nítidos (#111827), stroke-width entre 2.5 e 4, stroke-linecap="round", stroke-linejoin="round".
- SEM preenchimentos coloridos, SEM gradientes escuros (use fill="none" ou fill="#FFFFFF").`
      : `ESTILO: Ilustração vetorial vibrante de card colecionável didático.
- Use <defs> com 2 a 4 gradientes harmoniosos (fundo cênico + elemento principal centralizado em destaque).
- Cores vivas, formas expressivas e estética limpa de livro/jogo educativo.`;

    const svgPrompt = `Crie uma ilustração vetorial SVG limpa, reconhecível e completa representando: "${prompt}".

${styleDirective}

REGRAS ESTRITAS:
1. Retorne APENAS o código SVG começando com <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims.w} ${dims.h}" width="${dims.w}" height="${dims.h}"> e terminando com </svg>.
2. Sem markdown (\`\`\`), sem explicações e sem tags <text>.
3. Seja conciso e completo: use entre 20 e 45 formas vetoriais bem desenhadas (<path>, <circle>, <ellipse>, <rect>, <polygon>) com coordenadas inteiras (no máximo ~100 linhas) para garantir o fechamento </svg>.
4. Nunca use <script>, <foreignObject> ou links externos.`;

    this.reportStatus('generating_image', 'Desenhando ilustração vetorial com Gemini 3.8 Flash (Free Tier)...', {
      model: GEMINI_MODELS.FLASH_38,
    });

    const raw = await this.generateText(svgPrompt, {
      model: AUTO_MODEL_ID,
      taskType: 'vector_svg',
      temperature: 0.55,
      maxOutputTokens: 8192,
      thinkingLevel: 'low',
    });

    const svgCode = this.extractAndRepairSVG(raw, dims);
    if (!svgCode) {
      throw new Error('Não foi possível montar a ilustração vetorial.');
    }

    // Codifica UTF-8 para Base64 de forma segura no navegador
    const utf8Bytes = new TextEncoder().encode(svgCode);
    let binary = '';
    for (let i = 0; i < utf8Bytes.length; i++) {
      binary += String.fromCharCode(utf8Bytes[i]);
    }
    const base64Svg = btoa(binary);

    this.lastUsedModel = `${this.lastUsedModel || GEMINI_MODELS.FLASH_38} (SVG Free)`;
    this.reportStatus('success', 'Ilustração vetorial gerada', { model: this.lastUsedModel });
    return `data:image/svg+xml;base64,${base64Svg}`;
  }

  /**
   * Gera imagem utilizando Gemini Nano Banana 2.1 (prioritário) com fallback inteligente gratuito:
   * - Nano Banana 2.1 (quando há cota/billing ativo)
   * - Pollinations gratuito via proxy local (artes coloridas/RPG/3D sem CORS)
   * - Ilustração vetorial SVG pelo Gemini 4 Hydrogen / 3.8 Flash (100% Free Tier, ideal para colorir e fallback final)
   */
  async generateImageWithImagen(prompt, options = {}) {
    if (!this.apiKey) {
      throw new Error('Chave de API não informada.');
    }

    const {
      isColoringPage = false,
      aspectRatio = '1:1',
      imageSize = '1K',
      rawPrompt = false,
    } = options;

    // Se for modo de economia de tinta / colorir, ajusta o prompt para traço preto e branco limpo
    const adjustedPrompt = isColoringPage
      ? `Clean coloring book page for children, black and white line art only, bold outlines, no shading, no gradient, pure white background, cute cartoon style: ${prompt}`
      : rawPrompt
        ? prompt
        : `${prompt}, clean white background, high quality storybook style, minimal dark ink`;

    let quotaExhausted = Date.now() < this._nanoBananaQuotaCooldownUntil;

    // 1ª Tentativa: Gemini Nano Banana 2.1 (nativo multimodal v1beta)
    if (!quotaExhausted) {
      try {
        this.reportStatus('generating_image', `Desenhando ilustração com ${getModelDisplayName(GEMINI_MODELS.IMAGE_NANO_BANANA)}...`, {
          model: GEMINI_MODELS.IMAGE_NANO_BANANA,
        });
        const endpointNanoBanana = `${API_ROOT}/v1beta/models/${GEMINI_MODELS.IMAGE_NANO_BANANA}:generateContent`;

        const res = await fetch(endpointNanoBanana, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: adjustedPrompt }] }],
            generationConfig: {
              responseModalities: ['TEXT', 'IMAGE'],
              imageConfig: {
                aspectRatio,
                imageSize,
              },
            },
          }),
        });

        if (res.ok) {
          const data = await res.json();
          const candidateParts = data?.candidates?.[0]?.content?.parts || [];
          for (const part of candidateParts) {
            if (part.inlineData?.data) {
              const mime = part.inlineData.mimeType || 'image/png';
              this.lastUsedModel = GEMINI_MODELS.IMAGE_NANO_BANANA;
              this.reportStatus('success', 'Ilustração gerada', { model: GEMINI_MODELS.IMAGE_NANO_BANANA });
              return `data:${mime};base64,${part.inlineData.data}`;
            }
          }
        } else {
          if (res.status === 429) {
            quotaExhausted = true;
            this._nanoBananaQuotaCooldownUntil = Date.now() + 5 * 60 * 1000;
          }
          const errText = await res.text().catch(() => '');
          console.warn('[GeminiService] gemini-nano-banana-2.1 retornou status', res.status, errText.slice(0, 220));
        }
      } catch (e) {
        console.warn('[GeminiService] Falha na rota gemini-nano-banana-2.1:', e);
      }
    }

    // 2ª Tentativa: Fallback Imagen 4 / Imagen 3 predict (pula se já retornou 429 Free Tier para não atrasar)
    if (!quotaExhausted) {
      const imagenModels = ['imagen-4.0-generate-001', 'imagen-3.0-generate-002'];
      for (const imagenModel of imagenModels) {
        try {
          const endpointImagen = `${API_ROOT}/v1beta/models/${imagenModel}:predict`;
          const res = await fetch(endpointImagen, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': this.apiKey,
            },
            body: JSON.stringify({
              instances: [{ prompt: adjustedPrompt }],
              parameters: { sampleCount: 1, aspectRatio },
            }),
          });

          if (res.ok) {
            const data = await res.json();
            const b64 = data?.predictions?.[0]?.bytesBase64Encoded;
            if (b64) {
              const mime = data?.predictions?.[0]?.mimeType || 'image/png';
              this.lastUsedModel = imagenModel;
              this.reportStatus('success', 'Ilustração gerada', { model: imagenModel });
              return `data:${mime};base64,${b64}`;
            }
          }
        } catch (e) {
          console.warn(`[GeminiService] Falha na rota ${imagenModel} predict:`, e);
        }
      }
    }

    // 3ª Tentativa (Fallback Gratuito Automático):
    // - Para modo Colorir (traço P&B): gera SVG limpo via Gemini Free Tier primeiro
    // - Para artes coloridas (RPG / Didática / 3D): tenta Pollinations via proxy local (se fora de cooldown) e cai para SVG Gemini se indisponível
    if (!isColoringPage && Date.now() >= this._freeImageCooldownUntil) {
      try {
        this.reportStatus('generating_image', 'Nano Banana sem cota gratuita — gerando imagem no modo gratuito...');
        const proxyResp = await fetch('/api/free-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: adjustedPrompt, aspectRatio }),
        });

        if (proxyResp.ok) {
          const proxyData = await proxyResp.json();
          if (proxyData?.dataUrl) {
            this.lastUsedModel = 'pollinations-free';
            this.reportStatus('success', 'Imagem gerada (Modo Gratuito)', { model: 'pollinations-free' });
            return proxyData.dataUrl;
          }
        } else {
          this._freeImageCooldownUntil = Date.now() + 3 * 60 * 1000;
        }
      } catch (freeErr) {
        this._freeImageCooldownUntil = Date.now() + 3 * 60 * 1000;
        console.warn('[GeminiService] Proxy gratuito Pollinations indisponível, usando SVG Gemini Free Tier:', freeErr.message);
      }
    }

    // 4ª Tentativa (Fallback Garantido 100% Free Tier): Ilustração vetorial SVG gerada pela cadeia resiliente Gemini
    try {
      return await this.generateVectorIllustrationSVG(prompt, {
        isColoringPage,
        aspectRatio,
      });
    } catch (svgErr) {
      console.warn('[GeminiService] Cadeia SVG Gemini indisponível (503), usando ilustração temática local:', svgErr.message);
      return this.buildLocalFallbackCardSVG(prompt, { isColoringPage, aspectRatio });
    }
  }

  /**
   * Ilustração vetorial temática local de contingência (garante 0% de quebra
   * mesmo quando os servidores remotos de imagem e texto retornam 503 simultaneamente).
   */
  buildLocalFallbackCardSVG(prompt = '', options = {}) {
    const { isColoringPage = false, aspectRatio = '4:3' } = options;
    const dims =
      aspectRatio === '1:1'
        ? { w: 400, h: 400 }
        : aspectRatio === '16:9'
          ? { w: 480, h: 270 }
          : { w: 400, h: 300 };

    const lower = String(prompt || '').toLowerCase();
    const cx = dims.w / 2;
    const cy = dims.h / 2;

    let palette = ['#1e3a8a', '#3b82f6', '#fbbf24', '#f8fafc'];
    let motif = 'spark';
    if (/(planeta|space|espaco|espaço|sol|lua|estrela|galax|marte|terra|saturn)/i.test(lower)) {
      palette = ['#0f172a', '#312e81', '#f59e0b', '#38bdf8'];
      motif = 'space';
    } else if (/(planta|folha|floresta|fotoss|celula|célula|biolog|nature|arvore|árvore|animal)/i.test(lower)) {
      palette = ['#064e3b', '#10b981', '#a7f3d0', '#fde047'];
      motif = 'nature';
    } else if (/(matemat|frac|fraç|numero|número|geometr|omasp|equa|álgebra|algebra|calcul)/i.test(lower)) {
      palette = ['#1e1b4b', '#4f46e5', '#f59e0b', '#38bdf8'];
      motif = 'math';
    } else if (/(hist[óo]r|castelo|medieval|drag|rpg|heroi|herói|guerreir|espada|escudo)/i.test(lower)) {
      palette = ['#450a0a', '#b91c1c', '#fbbf24', '#fed7aa'];
      motif = 'rpg';
    }

    const stroke = isColoringPage ? '#111827' : palette[3];
    const bg = isColoringPage
      ? `<rect width="${dims.w}" height="${dims.h}" fill="#ffffff"/>`
      : `<defs>
          <linearGradient id="bgG" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${palette[0]}"/>
            <stop offset="100%" stop-color="${palette[1]}"/>
          </linearGradient>
          <radialGradient id="glowG" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="${palette[2]}" stop-opacity="0.45"/>
            <stop offset="100%" stop-color="${palette[2]}" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="${dims.w}" height="${dims.h}" fill="url(#bgG)"/>
        <circle cx="${cx}" cy="${cy}" r="${Math.min(dims.w, dims.h) * 0.42}" fill="url(#glowG)"/>`;

    let shape = '';
    if (motif === 'space') {
      shape = `
        <circle cx="${cx}" cy="${cy}" r="58" fill="${isColoringPage ? '#ffffff' : palette[2]}" stroke="${stroke}" stroke-width="4"/>
        <ellipse cx="${cx}" cy="${cy}" rx="98" ry="24" fill="none" stroke="${isColoringPage ? '#111827' : palette[3]}" stroke-width="5" transform="rotate(-18 ${cx} ${cy})"/>
        <circle cx="${cx - 110}" cy="${cy - 65}" r="5" fill="${stroke}"/>
        <circle cx="${cx + 120}" cy="${cy - 55}" r="4" fill="${stroke}"/>
        <circle cx="${cx + 95}" cy="${cy + 75}" r="6" fill="${stroke}"/>`;
    } else if (motif === 'nature') {
      shape = `
        <path d="M ${cx} ${cy + 75} C ${cx - 80} ${cy + 30}, ${cx - 70} ${cy - 60}, ${cx} ${cy - 80} C ${cx + 70} ${cy - 60}, ${cx + 80} ${cy + 30}, ${cx} ${cy + 75} Z" fill="${isColoringPage ? '#ffffff' : palette[2]}" stroke="${stroke}" stroke-width="4"/>
        <line x1="${cx}" y1="${cy + 85}" x2="${cx}" y2="${cy - 50}" stroke="${stroke}" stroke-width="4" stroke-linecap="round"/>
        <line x1="${cx}" y1="${cy + 15}" x2="${cx - 32}" y2="${cy - 10}" stroke="${stroke}" stroke-width="3" stroke-linecap="round"/>
        <line x1="${cx}" y1="${cy - 10}" x2="${cx + 32}" y2="${cy - 32}" stroke="${stroke}" stroke-width="3" stroke-linecap="round"/>`;
    } else if (motif === 'math') {
      shape = `
        <circle cx="${cx}" cy="${cy}" r="68" fill="${isColoringPage ? '#ffffff' : 'rgba(255,255,255,0.12)'}" stroke="${stroke}" stroke-width="3" stroke-dasharray="6 6"/>
        <polygon points="${cx},${cy - 62} ${cx + 58},${cy + 42} ${cx - 58},${cy + 42}" fill="${isColoringPage ? '#ffffff' : palette[2]}" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/>
        <circle cx="${cx}" cy="${cy + 8}" r="18" fill="${isColoringPage ? '#ffffff' : palette[3]}" stroke="${stroke}" stroke-width="3"/>`;
    } else if (motif === 'rpg') {
      shape = `
        <path d="M ${cx} ${cy - 78} L ${cx + 64} ${cy - 44} L ${cx + 52} ${cy + 32} L ${cx} ${cy + 82} L ${cx - 52} ${cy + 32} L ${cx - 64} ${cy - 44} Z" fill="${isColoringPage ? '#ffffff' : palette[2]}" stroke="${stroke}" stroke-width="5" stroke-linejoin="round"/>
        <polygon points="${cx},${cy - 36} ${cx + 12},${cy - 6} ${cx + 42},${cy - 6} ${cx + 18},${cy + 14} ${cx + 26},${cy + 44} ${cx},${cy + 26} ${cx - 26},${cy + 44} ${cx - 18},${cy + 14} ${cx - 42},${cy - 6} ${cx - 12},${cy - 6}" fill="${isColoringPage ? '#ffffff' : palette[0]}" stroke="${stroke}" stroke-width="2.5"/>`;
    } else {
      shape = `
        <circle cx="${cx}" cy="${cy}" r="64" fill="${isColoringPage ? '#ffffff' : 'rgba(255,255,255,0.14)'}" stroke="${stroke}" stroke-width="3"/>
        <polygon points="${cx},${cy - 68} ${cx + 18},${cy - 18} ${cx + 68},${cy} ${cx + 18},${cy + 18} ${cx},${cy + 68} ${cx - 18},${cy + 18} ${cx - 68},${cy} ${cx - 18},${cy - 18}" fill="${isColoringPage ? '#ffffff' : palette[2]}" stroke="${stroke}" stroke-width="4" stroke-linejoin="round"/>`;
    }

    const svgCode = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims.w} ${dims.h}" width="${dims.w}" height="${dims.h}">${bg}${shape}</svg>`;
    const utf8Bytes = new TextEncoder().encode(svgCode);
    let binary = '';
    for (let i = 0; i < utf8Bytes.length; i++) {
      binary += String.fromCharCode(utf8Bytes[i]);
    }
    this.lastUsedModel = 'local-svg-fallback';
    this.reportStatus('success', 'Ilustração vetorial de contingência gerada', { model: 'local-svg-fallback' });
    return `data:image/svg+xml;base64,${btoa(binary)}`;
  }

  /**
   * Transforma uma conversa com o Drácker em um livro infantil estruturado
   */
  async generateStorybookFromChat(chatHistory = [], options = {}) {
    if (!this.apiKey) {
      throw new Error('Chave de API não informada.');
    }

    const conversationText = chatHistory
      .map(m => `${m.role === 'user' ? 'DOCENTE' : 'DRÁCKER'}: ${m.parts?.map(p => p.text).join(' ')}`)
      .join('\n\n');

    const prompt = `Você é um autor premiado de literatura infantil e especialista em metodologias ativas pedagógicas do sistema "Drácker Adapta".
Sua tarefa é analisar a conversa pedagógica abaixo entre docente e o mascote Drácker (o dragãozinho marrom aventureiro da floresta encantada) e transformá-la em um LIVRO INFANTIL ILUSTRADO COMPLETO COM NO MÍNIMO 10 PÁGINAS SEQUENCIAIS.

PRINCÍPIO DE CONTINUIDADE: A conversa é a fonte de verdade. Se a história já começou a ser contada, continue-a a partir do ponto alcançado; não reinicie, substitua personagens, mude o conflito, o tema, o tom ou acontecimentos já estabelecidos. Preserve falas, ideias, exemplos e detalhes que dão identidade à história. Acrescente apenas ligações, descrições e detalhes pontuais necessários para organizar a narrativa em páginas e dar um encerramento coerente. Não reescreva a história como uma nova versão.

CONVERSA DE ORIGEM:
"""
${conversationText}
"""

REGRAS OBRIGATÓRIAS DO LIVRO:
1. O array "pages" DEVE CONTER OBRIGATORIAMENTE NO MÍNIMO 10 PÁGINAS SEQUENCIAIS (1, 2, 3, 4, 5, 6, 7, 8, 9, 10). É estritamente proibido gerar menos de 10 páginas.
2. CADA UMA DAS 10 PÁGINAS DEVE TER OBRIGATORIAMENTE UM "interactiveQuestion" (DESAFIO DE ATENÇÃO / PERGUNTA INTERATIVA). Exemplos:
   - "Desafio de Atenção: Quantos passarinhos você acha que estão no ninho?"
   - "Desafio de Atenção: Se o Drácker der 2 passos para a direita, onde ele vai parar?"
   - "Desafio de Atenção: Consegue encontrar e circular a fruta vermelha no galho?"
3. Personagens principais: Drácker (dragão marrom curioso) e sua turma da floresta encantada (a sábia Coruja, o ágil Esquilo, a esperta Raposa e o fofinho Coelho).
4. O livro deve ensinar de forma lúdica o tema discutido, respeitando a progressão e os acontecimentos da história já iniciada na conversa. As páginas devem continuar a narrativa, não criar uma história paralela ou substituta.
5. Estilo visual limpo (economia máxima de tinta de impressora): ilustrações em traço limpo (line art) para as crianças colorirem.
6. No objeto "lessonPlan", registre somente metodologia, etapas, materiais e duração mencionados na conversa. Não crie um novo plano; faça apenas ajustes pontuais para conectar a história à atividade. Preserve a dica de atenção ou autorregulação já discutida e informe sua base teórica em "theoreticalBasis". Não invente referências ou atribua a uma teoria conclusões que ela não sustenta.
7. Cada um dos 10 itens do array "pages" deve conter:
   - "pageNumber": número inteiro consecutivo (1, 2, 3, 4, 5, 6, 7, 8, 9, 10...).
   - "title": título do capítulo/página.
   - "text": narrativa calorosa para crianças (2 parágrafos curtos, excelente ritmo para leitura em sala de aula).
   - "dialogue": fala marcante do Drácker ou de outro personagem.
   - "interactiveQuestion": o desafio de atenção obrigatório desta página.
   - "imagePrompt": prompt em inglês para ilustração limpa em traço preto e branco.
8. REGRA OBRIGATÓRIA DE MATEMÁTICA E TEXTO: NUNCA use LaTeX nem envolva fórmulas em cifrões ($ ou $$). NUNCA escreva expressões como $\frac{1}{2}$ ou $x^2$. Escreva sempre em TEXTO CORRENTE, PURO E NATURAL em português (ex: "1/2", "metade", "x²", "raiz quadrada de 16", "2 + 2 = 4").
9. Retorne ESTRITAMENTE um objeto JSON válido, sem cercas de markdown extras ou comentários.

FORMATO JSON ESPERADO:
{
  "title": "Título Incrível do Livro",
  "subtitle": "Uma aventura com o Drácker e a Turma da Floresta",
  "theme": "Tema abordado",
  "synopsis": "Breve sinopse cativante da história.",
  "moralLesson": "Mensagem positiva e lição de aprendizado do livro.",
  "cover": {
    "title": "Título do Livro",
    "subtitle": "Subtítulo lúdico",
    "imagePrompt": "Clean line art children's storybook cover, cute brown dragon Drácker holding a book in fairy woodland, coloring book style"
  },
  "pages": [
    {
      "pageNumber": 1,
      "title": "Capítulo 1...",
      "text": "Texto da página 1...",
      "dialogue": "Fala...",
      "interactiveQuestion": "Desafio de Atenção da página 1...",
      "imagePrompt": "Clean coloring line art..."
    },
    { "pageNumber": 2, "title": "Capítulo 2...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 3, "title": "Capítulo 3...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 4, "title": "Capítulo 4...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 5, "title": "Capítulo 5...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 6, "title": "Capítulo 6...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 7, "title": "Capítulo 7...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 8, "title": "Capítulo 8...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 9, "title": "Capítulo 9...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 10, "title": "Capítulo 10...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." }
  ],
  "backCover": {
    "summary": "Resumo da contracapa...",
    "activity": "Grande desafio final prático para os alunos"
  },
  "lessonPlan": {
    "title": "Plano de aula",
    "duration": "Duração informada na conversa, se houver",
    "location": "Local informado na conversa, se houver",
    "materials": ["Materiais mencionados na conversa"],
    "activeMethodology": "Metodologia ativa escolhida na conversa; não propor outra",
    "stepByStep": {
      "beginning": "Etapa inicial conforme definida na conversa, se houver",
      "middle": "Desenvolvimento conforme definido na conversa, se houver",
      "ending": "Fechamento conforme definido na conversa, se houver"
    },
    "methodologyReference": "Estudioso ou especialista relacionado à metodologia, somente se sustentado pela conversa",
    "neuroscienceTip": "Dica breve de atenção ou autorregulação já discutida, com ajuste pontual se necessário",
    "theoreticalBasis": "Nome da teoria ou referência que sustenta a dica e explicação breve da relação; não inventar citações ou atribuições"
  }
}`;

    try {
      this.reportStatus('generating_storybook', 'Escrevendo Livro Infantil de 10 páginas com o Gemini 4 Hydrogen...');
      const responseText = await this.generateText(prompt, {
        model: options.model,
        taskType: 'storybook_10',
        temperature: 0.7,
        maxOutputTokens: 8192,
      });

      const parsed = safeJSONParse(responseText);
      if (!parsed || !parsed.title || !parsed.pages) {
        throw new Error('A resposta da IA não gerou a estrutura esperada do livro infantil.');
      }

      return parsed;
    } catch (err) {
      console.error('[GeminiService] Erro ao gerar livro infantil:', err);
      throw err;
    }
  }

  /**
   * Transforma uma conversa de metodologia ativa com o Drácker em um LIVRO-GUIA DOCENTE (10 páginas sequenciais com passo a passo da aula)
   */
  async generateTeacherGuideBookFromChat(chatHistory = [], options = {}) {
    if (!this.apiKey) {
      throw new Error('Chave de API não informada.');
    }

    const conversationText = chatHistory
      .map(m => `${m.role === 'user' ? 'DOCENTE' : 'DRÁCKER'}: ${m.parts?.map(p => p.text).join(' ')}`)
      .join('\n\n');

    const prompt = `Você é o Drácker, especialista em mediação pedagógica e metodologias ativas do sistema "Drácker Adapta".
Sua tarefa é organizar a conversa abaixo em um LIVRO-GUIA DOCENTE: um manual de aplicação da aula já planejada, com 10 páginas sequenciais. A paginação é editorial; não significa criar dez novas etapas nem uma nova metodologia.

ATENÇÃO CRUCIAL:
NÃO crie uma história infantil de ficção! Este livro NÃO é uma historinha para crianças.
Este livro é um manual direto para executar o plano discutido. A conversa é a fonte de verdade: preserve a metodologia ativa já nomeada, o objetivo, a sequência, os materiais, os tempos, as adaptações, os exemplos e as falas definidos. Não substitua nem reinicie a metodologia, não acrescente uma segunda proposta e não reescreva respostas já suficientes. Faça apenas ajustes pontuais de clareza, organização e ligação entre etapas. Se faltar um detalhe, apresente-o como sugestão opcional, nunca como algo já acordado. Use linguagem pedagógica natural, sem termos ou metáforas de culinária, tratando sempre de forma inclusiva como "docente" (nunca "professor" ou "professora").

CONVERSA DE ORIGEM:
"""
${conversationText}
"""

REGRAS OBRIGATÓRIAS DO GUIA DOCENTE:
1. O array "pages" deve conter 10 páginas sequenciais (1 a 10) para acomodar o manual. Distribua nelas as decisões e orientações que realmente aparecem na conversa, respeitando sua ordem: objetivo e metodologia escolhida; materiais e preparação; abertura; desenvolvimento da atividade; mediação; fechamento; adaptações discutidas; avaliação e dica final. Esses são agrupamentos editoriais, não etapas extras. Se precisar completar a paginação, divida orientações existentes em passos menores; não invente atividades, métodos, materiais, tempos ou adaptações, nem repita conteúdo para preencher páginas.
2. LOCAL: 100% EXECUTÁVEL NA SALA DE AULA (sem precisar de quadra ou pátio).
3. Cada página do array "pages" deve conter:
   - "pageNumber": número inteiro (1 a 10).
   - "title": Título claro da etapa da aula (ex: "Etapa 4: Aquecimento com Pergunta-Gatilho na Lousa").
  - "text": Orientação concisa e acionável derivada da conversa, explicando o que fazer e quando, sem reconstruir do zero o plano já estabelecido.
   - "dialogue": "Dica de Fala Docente" (Uma frase pronta em aspas para docente dizer em voz alta para os estudantes neste momento).
   - "interactiveQuestion": "Ação Imediata Docente" (Checklist prático: ex: "Escreva estas duas perguntas no canto da lousa e dê 3 minutos de silêncio para pensarem").
   - "imagePrompt": Prompt em inglês para ilustração diagramática de sala de aula em line art preto e branco (coloring style, classroom diagram, desks, blackboard).
4. REGRA OBRIGATÓRIA DE MATEMÁTICA E TEXTO: NUNCA use código LaTeX nem expressões delimitadas por cifrões ($ ou $$). NUNCA escreva expressões como $\frac{1}{2}$ ou $x^2$. Escreva sempre em TEXTO CORRENTE, PURO E NATURAL em português (ex: "1/2", "metade", "x²", "raiz quadrada de 16", "2 + 2 = 4").
5. Inclua uma dica final breve de atenção ou autorregulação que complemente, sem substituir, a orientação já discutida. No campo "theoreticalBasis", identifique a teoria ou referência que realmente fundamenta a dica e explique a relação em uma frase. Use referência de neurociência apenas quando pertinente; o modelo de redes atencionais de Posner e Rothbart ou o trabalho de Adele Diamond sobre funções executivas podem ser considerados se sustentarem a recomendação escolhida. Não confunda ciência cognitiva com neurociência nem invente obras, citações ou atribuições. Preserve a dica existente na conversa e faça somente o complemento teórico necessário.
6. Retorne ESTRITAMENTE um objeto JSON válido, sem texto adicional.

FORMATO JSON ESPERADO:
{
  "title": "Guia Prático de Aula: [Tema da Aula]",
  "subtitle": "Passo a Passo de Metodologia Ativa com o Drácker",
  "theme": "Guia Docente",
  "synopsis": "Manual de aplicação da metodologia e da sequência didática já definidas na conversa, com ajustes pontuais.",
  "moralLesson": "Mediação docente transforma carteiras comuns em verdadeiras expedições de descoberta!",
  "cover": {
    "title": "Guia Prático de Aula",
    "subtitle": "Metodologia Ativa Passo a Passo na Sala de Aula",
    "imagePrompt": "Clean line art coloring book illustration of a modern friendly classroom, teacher mediating students around desks, blackboard with notes, dragon mascot Drácker assisting"
  },
  "pages": [
    {
      "pageNumber": 1,
      "title": "Etapa 1: Alinhamento e Objetivo da Aula",
      "text": "Texto explicando a meta da aula...",
      "dialogue": "Turma, hoje nossa sala se transforma em um laboratório de descobertas!",
      "interactiveQuestion": "Ação Imediata: Escreva o objetivo no topo do quadro.",
      "imagePrompt": "Line art of classroom desks arranged for collaboration"
    },
    { "pageNumber": 2, "title": "Materiais e organização...", "text": "...", "dialogue": "...", "interactiveQuestion": "...", "imagePrompt": "..." },
    { "pageNumber": 3, "title": "Etapa 3: Organização Rápida da Sala...", "text": "...", "dialogue": "...", "interactiveQuestion": "...", "imagePrompt": "..." },
    { "pageNumber": 4, "title": "Etapa 4: Início e Pergunta-Gatilho...", "text": "...", "dialogue": "...", "interactiveQuestion": "...", "imagePrompt": "..." },
    { "pageNumber": 5, "title": "Etapa 5: O Desafio Ativo das Equipes...", "text": "...", "dialogue": "...", "interactiveQuestion": "...", "imagePrompt": "..." },
    { "pageNumber": 6, "title": "Etapa 6: Desenvolvimento e Produção...", "text": "...", "dialogue": "...", "interactiveQuestion": "...", "imagePrompt": "..." },
    { "pageNumber": 7, "title": "Etapa 7: Mediação Ativa nas Carteiras...", "text": "...", "dialogue": "...", "interactiveQuestion": "...", "imagePrompt": "..." },
    { "pageNumber": 8, "title": "Etapa 8: Partilha e Fechamento da Aula...", "text": "...", "dialogue": "...", "interactiveQuestion": "...", "imagePrompt": "..." },
    { "pageNumber": 9, "title": "Etapa 9: Adaptações e Plano B...", "text": "...", "dialogue": "...", "interactiveQuestion": "...", "imagePrompt": "..." },
    { "pageNumber": 10, "title": "Síntese e dica de atenção...", "text": "...", "dialogue": "...", "interactiveQuestion": "...", "imagePrompt": "..." }
  ],
  "backCover": {
    "summary": "Checklist Docente Concluído com Sucesso!",
    "activity": "Preencha a autoavaliação rápida da aula e anote os pontos altos das soluções dos alunos."
  },
  "lessonPlan": {
    "title": "Plano de aula",
    "duration": "Duração definida na conversa",
    "location": "Sala de aula",
    "materials": ["Materiais definidos na conversa"],
    "activeMethodology": "Metodologia ativa escolhida na conversa, sem substituição",
    "methodologyReference": "Referência pertinente à metodologia, sem atribuições inventadas",
    "stepByStep": {
      "beginning": "Início conforme combinado na conversa",
      "middle": "Desenvolvimento conforme combinado na conversa",
      "ending": "Fechamento conforme combinado na conversa"
    },
    "neuroscienceTip": "Dica breve de atenção/autorregulação que complementa a conversa",
    "theoreticalBasis": "Base teórica pertinente e explicação breve da relação"
  }
}`;

    try {
      this.reportStatus('generating_storybook', 'Estruturando Guia de Aula de 10 passos com o Gemini 4 Hydrogen...');
      const responseText = await this.generateText(prompt, {
        model: options.model,
        taskType: 'teacher_guide_10',
        temperature: 0.6,
        maxOutputTokens: 8192,
      });

      const parsed = safeJSONParse(responseText);
      if (!parsed || !parsed.title || !parsed.pages) {
        throw new Error('A resposta da IA não gerou a estrutura esperada do guia de aula.');
      }

      return parsed;
    } catch (err) {
      console.error('[GeminiService] Erro ao gerar guia de aula do professor:', err);
      throw err;
    }
  }

  /**
   * Transforma uma conversa em um LIVRO COMPLETO DE 20 PÁGINAS SEQUENCIAIS:
   * - Páginas 1 a 10: A História Infantil Ilustrada completa
   * - Páginas 11 a 20: O Guia Prático Docente de Metodologia Ativa
   */
  async generateFullStoryAndGuideBookFromChat(chatHistory = [], options = {}) {
    if (!this.apiKey) {
      throw new Error('Chave de API não informada.');
    }

    const conversationText = chatHistory
      .map(m => `${m.role === 'user' ? 'DOCENTE' : 'DRÁCKER'}: ${m.parts?.map(p => p.text).join(' ')}`)
      .join('\n\n');

    const prompt = `Você é o Drácker, autor de literatura pedagógica e especialista em metodologias ativas do sistema "Drácker Adapta".
Sua tarefa é organizar a conversa pedagógica abaixo em um LIVRO MESTRE COM 20 PÁGINAS: continuação fiel da história já iniciada e manual da aula já planejada. A paginação não autoriza reiniciar a história nem criar outra metodologia.

ESTRUTURA OBRIGATÓRIA DAS 20 PÁGINAS:
PARTE 1 - A HISTÓRIA INFANTIL ILUSTRADA (Páginas 1 a 10):
- Páginas 1 a 10: Continue a narrativa da conversa com Drácker e a turma da floresta. Preserve enredo, personagens, cenário, conflito, tom, fatos, diálogos e ordem dos acontecimentos já estabelecidos. Não recomece, substitua nem crie história paralela; acrescente apenas detalhes, transições e um encerramento coerente com o que já foi contado.
- Cada uma das 10 páginas da história deve ter:
  * "pageNumber": número inteiro (1 a 10).
  * "title": Título da página/capítulo (ex: "Capítulo 1: O Enigma da Clareira").
  * "text": Narrativa calorosa para as crianças lerem (2 parágrafos com excelente ritmo).
  * "dialogue": Fala marcante de um dos personagens.
  * "interactiveQuestion": "Desafio de Atenção" para as crianças interagirem com a página.
  * "imagePrompt": Prompt em inglês de desenho em traço limpo preto e branco para colorir (coloring book line art).

PARTE 2 - O GUIA PRÁTICO DE METODOLOGIA ATIVA (Páginas 11 a 20):
- Páginas 11 a 20: Distribua em ordem os objetivos, a metodologia já escolhida, as etapas, materiais, tempos, falas, adaptações e avaliação que aparecem na conversa. Use as páginas para explicar como aplicar o plano existente, não para criar outro. A dica de atenção/autorregulação e sua base teórica devem aparecer no fechamento do manual. Não acrescente ações ou decisões ausentes sem identificá-las como sugestões opcionais.
- Cada uma das páginas 11 a 20 deve ter:
  * "pageNumber": número inteiro (11 a 20).
  * "title": Título claro da etapa (ex: "Etapa 4: Aquecimento e Pergunta-Gatilho").
  * "text": Orientação prática baseada na conversa, sem reconstruir do zero o plano já estabelecido.
  * "dialogue": Dica de Fala Docente (frase entre aspas pronta para docente falar à turma).
  * "interactiveQuestion": Ação Imediata Docente (checklist prático).
  * "imagePrompt": Prompt em inglês de diagrama da sala de aula em line art preto e branco.

CONVERSA DE ORIGEM:
"""
${conversationText}
"""

REGRAS GERAIS:
1. O array "pages" DEVE CONTER OBRIGATORIAMENTE 20 PÁGINAS SEQUENCIAIS numeradas de 1 a 20.
2. REGRA OBRIGATÓRIA DE MATEMÁTICA E TEXTO: NUNCA use LaTeX nem expressões delimitadas por cifrões ($ ou $$). NUNCA escreva expressões como $\\frac{1}{2}$ ou $x^2$. Escreva sempre em TEXTO CORRENTE, PURO E NATURAL em português (ex: "1/2", "metade", "x²", "raiz quadrada de 16", "2 + 2 = 4").
3. Não use termos ou metáforas culinárias no manual. Inclua uma dica final de atenção ou autorregulação que complemente a conversa, sem substituí-la. Identifique no campo "theoreticalBasis" uma teoria ou referência que realmente sustente a dica e explique a relação. Use referências neurocientíficas somente quando pertinentes; não confunda ciência cognitiva com neurociência e não invente obras, citações ou atribuições. Se a conversa já contém a dica, preserve-a e acrescente apenas a fundamentação teórica com cautela.
4. Retorne ESTRITAMENTE um objeto JSON válido, sem texto adicional.

FORMATO JSON ESPERADO:
{
  "title": "Título Completo do Livro e Guia",
  "subtitle": "História Ilustrada + Guia de Metodologia Ativa de Aula",
  "theme": "História + Metodologia",
  "synopsis": "Continuação da história e manual de aplicação da metodologia ativa já definidas na conversa, com ajustes pontuais.",
  "moralLesson": "Aprender através do lúdico e da colaboração prática!",
  "cover": {
    "title": "Título do Livro",
    "subtitle": "História Infantil + Guia Prático de Aula",
    "imagePrompt": "Clean line art coloring book illustration, Drácker the friendly dragon with storybook and teacher guides in a charming classroom woodland setting"
  },
  "pages": [
    { "pageNumber": 1, "title": "Capítulo 1...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 2, "title": "Capítulo 2...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 3, "title": "Capítulo 3...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 4, "title": "Capítulo 4...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 5, "title": "Capítulo 5...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 6, "title": "Capítulo 6...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 7, "title": "Capítulo 7...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 8, "title": "Capítulo 8...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 9, "title": "Capítulo 9...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 10, "title": "Capítulo 10...", "text": "...", "dialogue": "...", "interactiveQuestion": "Desafio de Atenção...", "imagePrompt": "..." },
    { "pageNumber": 11, "title": "Etapa 1: Alinhamento e Metas...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." },
    { "pageNumber": 12, "title": "Materiais e organização...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." },
    { "pageNumber": 13, "title": "Etapa 3: Organização da Sala...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." },
    { "pageNumber": 14, "title": "Etapa 4: Aquecimento na Lousa...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." },
    { "pageNumber": 15, "title": "Etapa 5: O Desafio Ativo...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." },
    { "pageNumber": 16, "title": "Etapa 6: Desenvolvimento...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." },
    { "pageNumber": 17, "title": "Etapa 7: Mediação nas Carteiras...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." },
    { "pageNumber": 18, "title": "Etapa 8: Partilha dos Dragões...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." },
    { "pageNumber": 19, "title": "Etapa 9: Dicas para Imprevistos...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." },
    { "pageNumber": 20, "title": "Síntese e dica de atenção...", "text": "...", "dialogue": "...", "interactiveQuestion": "Ação Imediata...", "imagePrompt": "..." }
  ],
  "backCover": {
    "summary": "Resumo integrado contendo o encerramento da história e a síntese da metodologia ativa aplicada na aula.",
    "activity": "Desafio final para a turma e validação prática da missão pedagógica."
  },
  "lessonPlan": {
    "title": "Plano de aula",
    "duration": "Duração definida na conversa",
    "location": "Local definido na conversa",
    "materials": ["Materiais definidos na conversa"],
    "activeMethodology": "Metodologia ativa escolhida na conversa, sem substituição",
    "methodologyReference": "Referência pertinente à metodologia, sem atribuições inventadas",
    "stepByStep": {
      "beginning": "Início conforme combinado na conversa",
      "middle": "Desenvolvimento conforme combinado na conversa",
      "ending": "Fechamento conforme combinado na conversa"
    },
    "neuroscienceTip": "Dica de atenção ou autorregulação que complementa a conversa",
    "theoreticalBasis": "Base teórica pertinente e explicação breve da relação"
  }
}`;

    try {
      this.reportStatus('generating_storybook', 'Produzindo Edição Mestre de 20 páginas com o Gemini 4 Hydrogen...');
      const responseText = await this.generateText(prompt, {
        model: options.model,
        taskType: 'storybook_master_20',
        temperature: 0.7,
        maxOutputTokens: 16384,
      });

      const parsed = safeJSONParse(responseText);
      if (!parsed || !parsed.title || !parsed.pages || parsed.pages.length === 0) {
        throw new Error('A resposta da IA não gerou a estrutura esperada do livro de 20 páginas.');
      }

      return parsed;
    } catch (err) {
      console.error('[GeminiService] Erro ao gerar livro completo de 20 páginas:', err);
      throw err;
    }
  }
}

// Factory function para criar instância do serviço
export const createGeminiService = (apiKey, statusCallback = null) => {
  return new GeminiService(apiKey, statusCallback);
};

// Singleton para uso global (opcional)
let instance = null;

export const getGeminiService = (apiKey = null) => {
  if (!instance && apiKey) {
    instance = new GeminiService(apiKey);
  } else if (instance && apiKey) {
    instance.setApiKey(apiKey);
  }
  return instance;
};

export default GeminiService;
