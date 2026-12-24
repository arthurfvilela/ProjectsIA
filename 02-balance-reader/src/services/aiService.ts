import {
  PROVIDER_MODELS,
  resolveEffectiveModel,
  type AiModelPreset,
} from '../data/aiModels';
import { getLanguageByCode } from '../data/languages';
import {
  findEarlierMentions,
  normalizeText,
  retrieveRelevantPassages,
} from '../engine/contextIndex';
import { buildLocalContextProfile } from '../engine/textProcessor';
import { recordTokenUsage } from '../storage/db';
import type {
  AiConfig,
  AppSettings,
  ChatCitation,
  ChatMessage,
  DictionaryResult,
  DocumentContextProfile,
  DocumentEntity,
  ReaderDocument,
} from '../types/models';
import { translateText } from './lookupService';

interface ChromeLanguageModelSession {
  prompt: (input: string) => Promise<string>;
  destroy?: () => void;
}

interface ChromeLanguageModelAPI {
  create: (options?: { systemPrompt?: string }) => Promise<ChromeLanguageModelSession>;
}

function getChromeLanguageModel(): ChromeLanguageModelAPI | null {
  const maybeGlobal = globalThis as unknown as { LanguageModel?: ChromeLanguageModelAPI };
  return maybeGlobal.LanguageModel && typeof maybeGlobal.LanguageModel.create === 'function'
    ? maybeGlobal.LanguageModel
    : null;
}

export function hasUsableCloudAi(aiConfig: AiConfig): boolean {
  if (
    aiConfig.provider === 'gemini' ||
    aiConfig.provider === 'groq' ||
    aiConfig.provider === 'openrouter'
  ) {
    return aiConfig.apiKey.trim().length > 8;
  }
  if (aiConfig.provider === 'openai-compatible') {
    return aiConfig.customEndpoint.trim().length > 8;
  }
  if (aiConfig.provider === 'chrome-ai') {
    return getChromeLanguageModel() !== null;
  }
  return false;
}

export function getAiProviderLabel(aiConfig: AiConfig): string {
  const effectiveModel = resolveEffectiveModel(aiConfig.provider, aiConfig.model);
  switch (aiConfig.provider) {
    case 'gemini':
      return aiConfig.apiKey.trim()
        ? `Gemini (${effectiveModel})`
        : 'Gemini (sem token)';
    case 'groq':
      return aiConfig.apiKey.trim()
        ? `Groq (${effectiveModel})`
        : 'Groq (sem token)';
    case 'openrouter':
      return aiConfig.apiKey.trim()
        ? `OpenRouter (${effectiveModel})`
        : 'OpenRouter (sem token)';
    case 'chrome-ai':
      return getChromeLanguageModel()
        ? 'Chrome AI Local (Gemini Nano)'
        : 'Chrome AI (indisponível)';
    case 'openai-compatible':
      return aiConfig.customEndpoint.trim()
        ? 'Endpoint IA Customizado'
        : 'Endpoint (não configurado)';
    case 'free-smart':
    default:
      return 'Modo Gratuito Sem Token';
  }
}

export async function fetchAvailableModels(aiConfig: AiConfig): Promise<AiModelPreset[]> {
  if (aiConfig.provider === 'gemini') {
    const apiKey = aiConfig.apiKey.trim();
    if (!apiKey) {
      throw new Error('Cole seu token do Google AI Studio primeiro para listar os modelos da conta.');
    }
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`,
    );
    if (!response.ok) {
      throw new Error(`Não foi possível listar modelos Gemini (HTTP ${response.status}).`);
    }
    const data = (await response.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        description?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    const known = new Map(PROVIDER_MODELS.gemini.map((m) => [m.id, m]));
    const results: AiModelPreset[] = [];
    for (const m of data.models ?? []) {
      if (!m.name || !m.supportedGenerationMethods?.includes('generateContent')) continue;
      const id = m.name.replace(/^models\//, '');
      if (!id.startsWith('gemini') && !id.startsWith('gemma')) continue;
      const preset = known.get(id);
      results.push(
        preset ?? {
          id,
          label: m.displayName || id,
          description: m.description?.slice(0, 120) || 'Disponível na sua conta Gemini.',
        },
      );
    }
    return results.length > 0 ? results : PROVIDER_MODELS.gemini;
  }

  if (aiConfig.provider === 'groq') {
    const apiKey = aiConfig.apiKey.trim();
    if (!apiKey) {
      throw new Error('Cole seu token da Groq primeiro para listar os modelos da conta.');
    }
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) {
      throw new Error(`Não foi possível listar modelos Groq (HTTP ${response.status}).`);
    }
    const data = (await response.json()) as {
      data?: Array<{ id?: string; owned_by?: string }>;
    };
    const known = new Map(PROVIDER_MODELS.groq.map((m) => [m.id, m]));
    const results: AiModelPreset[] = (data.data ?? [])
      .filter((m) => m.id && !/whisper|tts|guard|embed|playai/i.test(m.id))
      .map(
        (m) =>
          known.get(m.id!) ?? {
            id: m.id!,
            label: m.id!,
            description: m.owned_by ? `Provedor: ${m.owned_by}` : 'Disponível na sua conta Groq.',
          },
      );
    return results.length > 0 ? results : PROVIDER_MODELS.groq;
  }

  if (aiConfig.provider === 'openrouter') {
    const response = await fetch('https://openrouter.ai/api/v1/models');
    if (!response.ok) {
      throw new Error(`Não foi possível listar modelos OpenRouter (HTTP ${response.status}).`);
    }
    const data = (await response.json()) as {
      data?: Array<{ id?: string; name?: string; description?: string }>;
    };
    const freeModels: AiModelPreset[] = (data.data ?? [])
      .filter((m) => m.id && (m.id === 'openrouter/free' || m.id.endsWith(':free')))
      .slice(0, 35)
      .map((m) => ({
        id: m.id!,
        label: m.name || m.id!,
        badge: 'Grátis',
        description: m.description?.slice(0, 120) || 'Modelo gratuito via OpenRouter.',
      }));
    const hasAuto = freeModels.some((m) => m.id === 'openrouter/free');
    if (!hasAuto) {
      freeModels.unshift(PROVIDER_MODELS.openrouter[0]);
    }
    return freeModels.length > 0 ? freeModels : PROVIDER_MODELS.openrouter;
  }

  if (aiConfig.provider === 'openai-compatible') {
    const base = aiConfig.customEndpoint.trim().replace(/\/+$/, '');
    if (!base) {
      throw new Error('Informe a URL base do endpoint primeiro.');
    }
    const headers: Record<string, string> = {};
    if (aiConfig.apiKey.trim()) headers.Authorization = `Bearer ${aiConfig.apiKey.trim()}`;
    const response = await fetch(`${base}/models`, { headers });
    if (!response.ok) {
      throw new Error(`Não foi possível listar modelos no endpoint (HTTP ${response.status}).`);
    }
    const data = (await response.json()) as { data?: Array<{ id?: string }> };
    const results = (data.data ?? [])
      .filter((m) => m.id)
      .map((m) => ({
        id: m.id!,
        label: m.id!,
        description: 'Modelo disponível neste endpoint.',
      }));
    return results.length > 0 ? results : PROVIDER_MODELS['openai-compatible'];
  }

  return [];
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil((text?.length ?? 0) / 4));
}

function isRateLimitError(status: number, errText: string): boolean {
  return status === 429 || /RESOURCE_EXHAUSTED|rate[_ -]?limit|quota|tokens? per min/i.test(errText);
}

function formatRateLimitMessage(providerLabel: string): Error {
  return new Error(
    `Limite de tokens/requisições atingido em ${providerLabel}. Aguarde alguns segundos ou troque para um modelo com maior cota (ex.: Flash-Lite) em Ajustes → IA.`,
  );
}

async function requestGeminiModel(
  model: string,
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  includeThinkingOff = /^gemini-2\.5-flash/i.test(model),
): Promise<{ ok: boolean; status: number; text?: string; errText?: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const generationConfig: Record<string, unknown> = {
    temperature: 0.25,
    maxOutputTokens: maxTokens,
  };
  if (includeThinkingOff) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    // Safe retry without thinkingConfig if this specific model rejects it
    if (includeThinkingOff && response.status === 400 && /thinking/i.test(errText)) {
      return requestGeminiModel(model, apiKey, systemPrompt, userPrompt, maxTokens, false);
    }
    return { ok: false, status: response.status, errText };
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
      totalTokenCount?: number;
    };
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();

  const meta = data.usageMetadata;
  void recordTokenUsage({
    provider: 'gemini',
    model,
    inputTokens: meta?.promptTokenCount ?? estimateTokens(systemPrompt + userPrompt),
    outputTokens: meta?.candidatesTokenCount ?? estimateTokens(text ?? ''),
    thinkingTokens: meta?.thoughtsTokenCount ?? 0,
    totalTokens: meta?.totalTokenCount,
  });

  return { ok: true, status: response.status, text };
}

async function callGenerativeText(
  systemPrompt: string,
  userPrompt: string,
  aiConfig: AiConfig,
  maxTokens = 700,
): Promise<string> {
  if (aiConfig.provider === 'gemini') {
    const apiKey = aiConfig.apiKey.trim();
    if (!apiKey) {
      throw new Error('Informe seu token gratuito do Google AI Studio em Ajustes → IA.');
    }
    const model = resolveEffectiveModel('gemini', aiConfig.model);
    let result = await requestGeminiModel(model, apiKey, systemPrompt, userPrompt, maxTokens);

    // Friendly auto-fallback if the selected model is unavailable/deprecated on this account
    if (
      !result.ok &&
      (result.status === 404 || (result.status === 400 && /model|not found|unsupported/i.test(result.errText ?? ''))) &&
      model !== 'gemini-2.0-flash'
    ) {
      result = await requestGeminiModel('gemini-2.0-flash', apiKey, systemPrompt, userPrompt, maxTokens);
    }

    if (!result.ok) {
      if (isRateLimitError(result.status, result.errText ?? '')) {
        throw formatRateLimitMessage(`Gemini (${model})`);
      }
      if (result.status === 404) {
        throw new Error(
          `O modelo "${model}" não está disponível para sua chave. Abra Ajustes → IA e escolha outro modelo na lista.`,
        );
      }
      throw new Error(`Erro na API Gemini (${result.status}): ${(result.errText ?? '').slice(0, 180)}`);
    }

    if (!result.text) {
      throw new Error('A API Gemini retornou uma resposta vazia.');
    }
    return result.text;
  }

  if (
    aiConfig.provider === 'groq' ||
    aiConfig.provider === 'openrouter' ||
    aiConfig.provider === 'openai-compatible'
  ) {
    const isGroq = aiConfig.provider === 'groq';
    const isOpenRouter = aiConfig.provider === 'openrouter';
    const endpoint = isGroq
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : isOpenRouter
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : `${aiConfig.customEndpoint.trim().replace(/\/+$/, '')}/chat/completions`;

    if ((isGroq || isOpenRouter) && !aiConfig.apiKey.trim()) {
      throw new Error(
        `Informe seu token gratuito ${isGroq ? 'da Groq' : 'do OpenRouter'} em Ajustes → IA.`,
      );
    }
    if (!isGroq && !isOpenRouter && !aiConfig.customEndpoint.trim()) {
      throw new Error('Informe a URL do endpoint compatível com OpenAI em Ajustes → IA.');
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (aiConfig.apiKey.trim()) {
      headers.Authorization = `Bearer ${aiConfig.apiKey.trim()}`;
    }
    if (isOpenRouter) {
      headers['HTTP-Referer'] = typeof window !== 'undefined' ? window.location.origin : 'https://balancereader.app';
      headers['X-Title'] = 'BalanceReader';
    }

    const model = resolveEffectiveModel(aiConfig.provider, aiConfig.model);

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.25,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      if (isRateLimitError(response.status, errText)) {
        const providerName = isGroq ? 'Groq' : isOpenRouter ? 'OpenRouter' : 'Endpoint IA';
        throw formatRateLimitMessage(`${providerName} (${model})`);
      }
      throw new Error(`Erro na API de IA (${response.status}): ${errText.slice(0, 180)}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
      };
    };
    const text = data.choices?.[0]?.message?.content?.trim();
    void recordTokenUsage({
      provider: aiConfig.provider,
      model,
      inputTokens: data.usage?.prompt_tokens ?? estimateTokens(systemPrompt + userPrompt),
      outputTokens: data.usage?.completion_tokens ?? estimateTokens(text ?? ''),
      totalTokens: data.usage?.total_tokens,
    });

    if (!text) {
      throw new Error('O provedor de IA retornou uma resposta vazia.');
    }
    return text;
  }

  if (aiConfig.provider === 'chrome-ai') {
    const api = getChromeLanguageModel();
    if (!api) {
      throw new Error('Chrome AI local (Gemini Nano) não está disponível neste navegador/aparelho.');
    }
    const session = await api.create({ systemPrompt });
    try {
      const result = await session.prompt(userPrompt);
      const trimmed = result.trim();
      void recordTokenUsage({
        provider: 'chrome-ai',
        model: 'gemini-nano-local',
        inputTokens: estimateTokens(systemPrompt + userPrompt),
        outputTokens: estimateTokens(trimmed),
      });
      return trimmed;
    } finally {
      session.destroy?.();
    }
  }

  throw new Error('Nenhum provedor de IA generativa configurado.');
}

function buildRepresentativeSample(doc: ReaderDocument, maxChars = 12000): string {
  const all = doc.paragraphs.map((p) => p.text).filter(Boolean);
  if (all.length === 0) return doc.title;

  const joined = all.join('\n\n');
  if (joined.length <= maxChars) return joined;

  const slices = 4;
  const chunkSize = Math.floor(maxChars / slices);
  const parts: string[] = [];

  for (let i = 0; i < slices; i += 1) {
    const ratio = i / (slices - 1);
    const start = Math.floor(ratio * Math.max(0, joined.length - chunkSize));
    const label = i === 0 ? 'INÍCIO' : i === slices - 1 ? 'FIM' : `PARTE ${i + 1}/${slices}`;
    parts.push(`[${label}]\n${joined.slice(start, start + chunkSize)}`);
  }

  return parts.join('\n\n');
}

export function findEntityMatch(
  doc: ReaderDocument,
  term: string,
): DocumentEntity | null {
  const entities = doc.contextProfile?.charactersOrEntities;
  if (!entities || entities.length === 0) return null;

  const normTerm = normalizeText(term).replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
  if (normTerm.length < 3) return null;

  for (const entity of entities) {
    const normName = normalizeText(entity.name);
    if (normName === normTerm) return entity;
    const nameParts = normName.split(' ').filter((p) => p.length >= 3);
    if (nameParts.includes(normTerm)) return entity;
  }

  return null;
}

export async function generateDocumentContextProfile(
  doc: ReaderDocument,
  settings: AppSettings,
): Promise<DocumentContextProfile> {
  if (!hasUsableCloudAi(settings.aiConfig)) {
    return buildLocalContextProfile(doc.title, doc.paragraphs, doc.sourceLanguage);
  }

  // Adaptive sample budget to avoid exhausting Groq/free-tier TPM limits
  const sampleLimit = settings.aiConfig.provider === 'groq' ? 7000 : 12000;
  const sample = buildRepresentativeSample(doc, sampleLimit);
  const targetLangName = getLanguageByCode(
    doc.targetLanguageOverride || settings.defaultTargetLanguage,
  ).name;

  const systemPrompt =
    'Analise o texto e responda APENAS JSON válido (sem markdown): {"summary":"...","genre":"...","domain":"...","detectedLanguage":"pt|en|es|...","charactersOrEntities":[{"name":"...","role":"...","details":"..."}],"keyTerms":[{"term":"...","meaning":"..."}]}.';

  const userPrompt = `Título: ${doc.title}
Idioma: ${targetLangName}
Mapeie resumo (2-3 frases), gênero, domínio, até 8 personagens/entidades e até 8 termos-chave/jargões.

Amostra:
${sample}`;

  const raw = await callGenerativeText(systemPrompt, userPrompt, settings.aiConfig, 900);
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  const jsonSlice =
    jsonStart >= 0 && jsonEnd > jsonStart ? cleaned.slice(jsonStart, jsonEnd + 1) : cleaned;

  const parsed = JSON.parse(jsonSlice) as Partial<DocumentContextProfile>;

  return {
    summary: parsed.summary?.trim() || 'Resumo gerado por IA.',
    genre: parsed.genre?.trim() || undefined,
    domain: parsed.domain?.trim() || 'Leitura geral',
    detectedLanguage: parsed.detectedLanguage?.trim() || doc.sourceLanguage,
    charactersOrEntities: Array.isArray(parsed.charactersOrEntities)
      ? parsed.charactersOrEntities
          .filter(
            (item) =>
              item &&
              typeof item.name === 'string' &&
              typeof item.role === 'string' &&
              typeof item.details === 'string',
          )
          .slice(0, 12)
      : [],
    keyTerms: Array.isArray(parsed.keyTerms)
      ? parsed.keyTerms
          .filter((item) => item && typeof item.term === 'string' && typeof item.meaning === 'string')
          .slice(0, 12)
      : [],
    generatedBy: 'ai',
    updatedAt: Date.now(),
  };
}

export async function explainWordInContext(params: {
  doc: ReaderDocument;
  paragraphIndex: number;
  term: string;
  sentence: string;
  sourceLanguage: string;
  targetLanguage: string;
  literalTranslation: string | null;
  dictionary: DictionaryResult | null;
  settings: AppSettings;
}): Promise<{
  explanation: string;
  origin: 'ai' | 'local';
  providerLabel: string;
  sentenceTranslation: string | null;
  earlierMentions: ChatCitation[];
  entityMatch: DocumentEntity | null;
}> {
  const {
    doc,
    paragraphIndex,
    term,
    sentence,
    sourceLanguage,
    targetLanguage,
    literalTranslation,
    dictionary,
    settings,
  } = params;

  const earlierMentions = findEarlierMentions(doc, term, paragraphIndex, 4);
  const entityMatch = findEntityMatch(doc, term);
  const matchingKeyTerm = doc.contextProfile?.keyTerms.find(
    (k) => normalizeText(k.term) === normalizeText(term),
  );

  // Deep generative AI explanation
  if (hasUsableCloudAi(settings.aiConfig)) {
    const prevParagraph = doc.paragraphs[paragraphIndex - 1]?.text ?? '';
    const currentParagraph = doc.paragraphs[paragraphIndex]?.text ?? sentence;
    const nextParagraph = doc.paragraphs[paragraphIndex + 1]?.text ?? '';
    const tgtLangName = getLanguageByCode(targetLanguage).name;

    // Token-saving entity injection: full details only when matched, compact names only for capitalized terms
    const looksProperNoun = /^\p{Lu}/u.test(term.trim());
    const entityLine = entityMatch
      ? `Entidade: ${entityMatch.name} (${entityMatch.role}) — ${entityMatch.details.slice(0, 180)}`
      : looksProperNoun && doc.contextProfile?.charactersOrEntities?.length
        ? `Entidades na obra: ${doc.contextProfile.charactersOrEntities.map((e) => e.name).join(', ')}`
        : '';

    const earlierBlock = earlierMentions
      .slice(0, 2)
      .map((m) => `§${m.paragraphIndex + 1}: "${m.excerpt.slice(0, 120)}"`)
      .join('\n');

    const systemPrompt = `Tutor de leitura conciso. Responda em ${tgtLangName} (2-4 frases diretas, sem saudações):
- Personagem/entidade: papel e referências anteriores (sem spoilers).
- Jargão/técnico: explicação didática (nunca diga "mesmo idioma").
- Expressão/poesia/idioma: sentido real neste contexto + equivalente natural.`;

    const userPrompt = `Obra: "${doc.title}"${doc.contextProfile?.domain ? ` (${doc.contextProfile.domain})` : ''}
${doc.contextProfile?.summary ? `Resumo: ${doc.contextProfile.summary.slice(0, 240)}` : ''}
${entityLine}
${earlierBlock ? `Antes:\n${earlierBlock}` : ''}
Termo: "${term}"${literalTranslation ? ` (literal: "${literalTranslation}")` : ''}
Frase: "${sentence.slice(0, 280)}"
Contexto: ${prevParagraph ? `${prevParagraph.slice(-180)} ` : ''}${currentParagraph.slice(0, 480)}${nextParagraph ? ` ${nextParagraph.slice(0, 180)}` : ''}`;

    const explanation = await callGenerativeText(systemPrompt, userPrompt, settings.aiConfig, 360);
    return {
      explanation,
      origin: 'ai',
      providerLabel: getAiProviderLabel(settings.aiConfig),
      sentenceTranslation: null,
      earlierMentions,
      entityMatch,
    };
  }

  // Free smart mode without API token: combine entities, earlier mentions, key terms, dictionary & sentence translation
  const parts: string[] = [];

  if (entityMatch) {
    parts.push(`**${entityMatch.name}** (${entityMatch.role}): ${entityMatch.details}`);
  }

  if (matchingKeyTerm) {
    parts.push(`No contexto desta obra: ${matchingKeyTerm.meaning}.`);
  }

  if (sourceLanguage !== targetLanguage) {
    const sentenceResult = await translateText(sentence, sourceLanguage, targetLanguage);
    if (sentenceResult.translation) {
      parts.push(`Sentido da frase no contexto: "${sentenceResult.translation}"`);
    }
    if (earlierMentions.length > 0) {
      parts.push(
        `Encontrei ${earlierMentions.length} referência(s) anterior(es) a "${term}" neste arquivo — veja os trechos abaixo para relembrar o contexto.`,
      );
    }
    if (parts.length === 0 && literalTranslation) {
      parts.push(`Tradução rápida: "${literalTranslation}".`);
    }
    return {
      explanation:
        parts.join('\n\n') ||
        'Conecte um token gratuito (Gemini, Groq ou OpenRouter) em Ajustes para explicações profundas de personagens, poesia e contexto.',
      origin: 'local',
      providerLabel: 'Modo Gratuito Sem Token',
      sentenceTranslation: sentenceResult.translation,
      earlierMentions,
      entityMatch,
    };
  }

  // Same-language reading (technical/literary jargon!)
  if (dictionary?.definitions?.[0]?.definition) {
    parts.push(`Definição aplicada à leitura: ${dictionary.definitions[0].definition}`);
  }
  if (earlierMentions.length > 0) {
    parts.push(
      `Encontrei ${earlierMentions.length} ocorrência(s) anterior(es) de "${term}" neste documento — confira abaixo para ver como o autor já usou o conceito.`,
    );
  }
  if (parts.length === 0) {
    parts.push(
      `Para receber uma explicação didática sob medida para o jargão "${term}" neste trecho (além de personagens, metáforas e poesia), conecte um token gratuito em Ajustes → IA.`,
    );
  }

  return {
    explanation: parts.join('\n\n'),
    origin: 'local',
    providerLabel: 'Modo Gratuito Sem Token',
    sentenceTranslation: null,
    earlierMentions,
    entityMatch,
  };
}

export async function askDocumentChat(params: {
  doc: ReaderDocument;
  question: string;
  history: ChatMessage[];
  currentParagraphIndex: number;
  settings: AppSettings;
}): Promise<{ answer: string; citations: ChatCitation[]; origin: 'ai' | 'local' }> {
  const { doc, question, history, currentParagraphIndex, settings } = params;

  if (doc.paragraphs.length === 0) {
    return {
      answer:
        'Ainda não há texto carregado desta aba. Clique no ícone de recarregar (↻) no topo do painel ou, se for um PDF local (file://), ative “Permitir acesso a URLs de arquivo” em chrome://extensions → BalanceReader → Detalhes.',
      citations: [],
      origin: 'local',
    };
  }

  const relevant = retrieveRelevantPassages(doc, question, currentParagraphIndex, 6);
  const citations: ChatCitation[] = relevant.slice(0, 4).map((r) => ({
    paragraphIndex: r.paragraphIndex,
    excerpt: r.excerpt,
  }));

  if (!hasUsableCloudAi(settings.aiConfig)) {
    if (relevant.length === 0) {
      return {
        answer:
          'Não encontrei trechos diretos para essa pergunta na busca local. Conecte um token gratuito de IA (Google Gemini, Groq ou OpenRouter) em Ajustes para conversar livremente sobre o documento!',
        citations: [],
        origin: 'local',
      };
    }

    const intro = `Modo sem token ativo — encontrei ${relevant.length} trecho(s) relacionado(s) no próprio documento. Clique em qualquer citação abaixo para pular até o local, ou conecte um token gratuito em Ajustes → IA para respostas completas e explicadas.`;
    return {
      answer: intro,
      citations,
      origin: 'local',
    };
  }

  const targetLangName = getLanguageByCode(
    doc.targetLanguageOverride || settings.defaultTargetLanguage,
  ).name;

  const currentPara = doc.paragraphs[currentParagraphIndex]?.text ?? '';
  let passageBlock = relevant
    .slice(0, 4)
    .map((r) => `[§${r.paragraphIndex + 1}] ${r.excerpt.slice(0, 220)}`)
    .join('\n\n');

  if (!passageBlock.trim() && doc.paragraphs.length > 0) {
    passageBlock = doc.paragraphs
      .slice(0, 6)
      .map((p) => `[§${p.index + 1}] ${p.text.slice(0, 380)}`)
      .join('\n\n')
      .slice(0, 2400);
  }

  const entitiesBlock = doc.contextProfile?.charactersOrEntities?.length
    ? doc.contextProfile.charactersOrEntities
        .slice(0, 8)
        .map((e) => `${e.name} (${e.role})`)
        .join(', ')
    : '';

  const recentHistory = history
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'Leitor' : 'IA'}: ${m.content.slice(0, 260)}`)
    .join('\n');

  const systemPrompt = `Assistente de leitura do BalanceReader. Responda em ${targetLangName}, claro e direto, priorizando o texto (cite §N quando útil) e evitando spoilers além de §${currentParagraphIndex + 1}.`;

  const userPrompt = `Obra: "${doc.title}"${doc.contextProfile?.domain ? ` (${doc.contextProfile.domain})` : ''}
${doc.contextProfile?.summary ? `Resumo: ${doc.contextProfile.summary.slice(0, 260)}` : ''}
${entitiesBlock ? `Entidades: ${entitiesBlock}` : ''}
Posição (§${currentParagraphIndex + 1}): "${currentPara.slice(0, 300)}"
Trechos:
${passageBlock}
${recentHistory ? `\nHistórico:\n${recentHistory}` : ''}
Pergunta: ${question}`;

  const answer = await callGenerativeText(systemPrompt, userPrompt, settings.aiConfig, 650);
  return { answer, citations, origin: 'ai' };
}

export async function analyzeImageInContext(params: {
  doc: ReaderDocument;
  imageDataUrl: string;
  mimeType: string;
  caption?: string;
  surroundingText: string;
  question?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  settings: AppSettings;
}): Promise<{ answer: string; origin: 'ai' | 'local'; providerLabel: string }> {
  const { doc, imageDataUrl, mimeType, caption, surroundingText, question, history, settings } =
    params;

  if (!hasUsableCloudAi(settings.aiConfig)) {
    const parts: string[] = [];
    if (caption) parts.push(`Legenda / descrição encontrada: "${caption}".`);
    if (surroundingText) parts.push(`Trecho próximo: "${surroundingText.slice(0, 260)}".`);
    parts.push(
      'Para analisar visualmente gráficos, diagramas, tabelas ou fórmulas desta imagem com IA, conecte um token gratuito do Google Gemini ou Groq em Ajustes → IA.',
    );
    return {
      answer: parts.join('\n\n'),
      origin: 'local',
      providerLabel: 'Modo Gratuito Sem Token',
    };
  }

  const targetLangName = getLanguageByCode(
    doc.targetLanguageOverride || settings.defaultTargetLanguage,
  ).name;

  const base64Data = imageDataUrl.includes(',') ? imageDataUrl.split(',')[1] : imageDataUrl;
  const recentQa = (history ?? [])
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'Leitor' : 'IA'}: ${m.content}`)
    .join('\n');

  const promptText = `Você é um tutor de leitura multimodal integrado ao BalanceReader.
Responda em ${targetLangName}, de forma clara, objetiva e didática (sem saudações).

Obra: "${doc.title}"
${doc.contextProfile?.domain ? `Tema: ${doc.contextProfile.domain}` : ''}
${caption ? `Legenda/título da imagem: "${caption}"` : ''}
${surroundingText ? `Contexto do texto ao redor: "${surroundingText.slice(0, 700)}"` : ''}
${recentQa ? `\nPerguntas anteriores sobre esta imagem:\n${recentQa}` : ''}

${
  question?.trim()
    ? `Pergunta específica do leitor sobre esta imagem: ${question.trim()}`
    : 'Explique o que esta imagem, gráfico, diagrama ou tabela mostra, destaque os elementos principais (eixos, rótulos, valores ou fórmulas visíveis) e diga como ela se conecta ao texto.'
}`;

  const aiConfig = settings.aiConfig;

  if (aiConfig.provider === 'gemini') {
    const apiKey = aiConfig.apiKey.trim();
    const primaryModel = resolveEffectiveModel('gemini', aiConfig.model);
    const sendGemini = async (model: string, includeThinkingOff = /^gemini-2\.5-flash/i.test(model)) => {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model,
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const generationConfig: Record<string, unknown> = {
        temperature: 0.25,
        maxOutputTokens: 700,
      };
      if (includeThinkingOff) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: promptText },
                { inlineData: { mimeType: mimeType || 'image/jpeg', data: base64Data } },
              ],
            },
          ],
          generationConfig,
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        if (includeThinkingOff && res.status === 400 && /thinking/i.test(errText)) {
          return sendGemini(model, false);
        }
        return { ok: false, status: res.status, errText };
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          thoughtsTokenCount?: number;
          totalTokenCount?: number;
        };
      };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
      const meta = data.usageMetadata;
      void recordTokenUsage({
        provider: 'gemini',
        model,
        inputTokens: meta?.promptTokenCount ?? estimateTokens(promptText) + 258,
        outputTokens: meta?.candidatesTokenCount ?? estimateTokens(text ?? ''),
        thinkingTokens: meta?.thoughtsTokenCount ?? 0,
        totalTokens: meta?.totalTokenCount,
      });
      return { ok: true, status: res.status, text };
    };

    let res = await sendGemini(primaryModel);
    let usedModel = primaryModel;
    if (!res.ok && (res.status === 404 || res.status === 400) && primaryModel !== 'gemini-2.0-flash') {
      res = await sendGemini('gemini-2.0-flash');
      usedModel = 'gemini-2.0-flash';
    }
    if (!res.ok || !res.text) {
      if (isRateLimitError(res.status, res.errText ?? '')) {
        throw formatRateLimitMessage(`Gemini (${usedModel})`);
      }
      throw new Error(`Erro ao analisar imagem no Gemini (${res.status}): ${(res.errText ?? '').slice(0, 160)}`);
    }
    return { answer: res.text, origin: 'ai', providerLabel: `Gemini (${usedModel})` };
  }

  if (
    aiConfig.provider === 'groq' ||
    aiConfig.provider === 'openrouter' ||
    aiConfig.provider === 'openai-compatible'
  ) {
    const isGroq = aiConfig.provider === 'groq';
    const isOpenRouter = aiConfig.provider === 'openrouter';
    const endpoint = isGroq
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : isOpenRouter
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : `${aiConfig.customEndpoint.trim().replace(/\/+$/, '')}/chat/completions`;

    let visionModel = resolveEffectiveModel(aiConfig.provider, aiConfig.model);
    if (isGroq && !/llama-4|vision|scout|maverick/i.test(visionModel)) {
      visionModel = 'meta-llama/llama-4-scout-17b-16e-instruct';
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (aiConfig.apiKey.trim()) headers.Authorization = `Bearer ${aiConfig.apiKey.trim()}`;
    if (isOpenRouter) {
      headers['HTTP-Referer'] =
        typeof window !== 'undefined' ? window.location.origin : 'https://balancereader.app';
      headers['X-Title'] = 'BalanceReader';
    }

    const sendOpenAiVision = async (model: string) => {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          temperature: 0.25,
          max_tokens: 900,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: promptText },
                { type: 'image_url', image_url: { url: imageDataUrl } },
              ],
            },
          ],
        }),
      });
      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        return { ok: false, status: response.status, errText };
      }
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      void recordTokenUsage({
        provider: aiConfig.provider,
        model,
        inputTokens: data.usage?.prompt_tokens ?? estimateTokens(promptText) + 300,
        outputTokens: data.usage?.completion_tokens ?? estimateTokens(text ?? ''),
        totalTokens: data.usage?.total_tokens,
      });
      return { ok: true, status: response.status, text };
    };

    let res = await sendOpenAiVision(visionModel);
    let usedModel = visionModel;
    if (!res.ok && isOpenRouter && visionModel !== 'google/gemma-3-27b-it:free') {
      res = await sendOpenAiVision('google/gemma-3-27b-it:free');
      usedModel = 'google/gemma-3-27b-it:free';
    }
    if (!res.ok || !res.text) {
      if (isRateLimitError(res.status, res.errText ?? '')) {
        throw formatRateLimitMessage(`${isGroq ? 'Groq' : isOpenRouter ? 'OpenRouter' : 'Endpoint IA'} (${usedModel})`);
      }
      throw new Error(
        `Erro ao analisar imagem (${res.status}): ${(res.errText ?? '').slice(0, 160)}. Se este modelo não aceitar imagens, escolha Gemini ou Llama 4 Scout em Ajustes.`,
      );
    }

    const labelPrefix = isGroq ? 'Groq' : isOpenRouter ? 'OpenRouter' : 'Endpoint IA';
    return { answer: res.text, origin: 'ai', providerLabel: `${labelPrefix} (${usedModel})` };
  }

  throw new Error('Este provedor não suporta análise de imagens. Selecione Gemini, Groq ou OpenRouter em Ajustes → IA.');
}

export async function testAiConnection(settings: AppSettings): Promise<string> {
  if (!hasUsableCloudAi(settings.aiConfig)) {
    return 'Modo gratuito sem token ativo (usa busca local + dicionário + tradução de frase).';
  }
  const reply = await callGenerativeText(
    'Responda em uma única frase curta em português confirmando conexão.',
    'Diga apenas: Conexão com BalanceReader funcionando perfeitamente.',
    settings.aiConfig,
    100,
  );
  return reply;
}
