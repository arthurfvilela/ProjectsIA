import { getLanguageByCode } from '../data/languages';
import { buildLocalContextProfile } from '../engine/textProcessor';
import type {
  AiConfig,
  AppSettings,
  DictionaryResult,
  DocumentContextProfile,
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

function hasUsableCloudAi(aiConfig: AiConfig): boolean {
  if (aiConfig.provider === 'gemini' || aiConfig.provider === 'groq') {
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
  switch (aiConfig.provider) {
    case 'gemini':
      return aiConfig.apiKey.trim() ? `Gemini (${aiConfig.model || 'gemini-2.5-flash'})` : 'Gemini (sem chave)';
    case 'groq':
      return aiConfig.apiKey.trim() ? `Groq (${aiConfig.model || 'llama-3.3-70b-versatile'})` : 'Groq (sem chave)';
    case 'chrome-ai':
      return getChromeLanguageModel() ? 'Chrome AI Local (Gemini Nano)' : 'Chrome AI (indisponível)';
    case 'openai-compatible':
      return aiConfig.customEndpoint.trim() ? 'Endpoint IA Customizado' : 'Endpoint (não configurado)';
    case 'free-smart':
    default:
      return 'Modo Gratuito Sem Chave';
  }
}

async function callGenerativeText(
  systemPrompt: string,
  userPrompt: string,
  aiConfig: AiConfig,
): Promise<string> {
  if (aiConfig.provider === 'gemini') {
    const apiKey = aiConfig.apiKey.trim();
    if (!apiKey) {
      throw new Error('Informe sua chave gratuita do Google AI Studio nas Configurações.');
    }
    const model = (aiConfig.model || 'gemini-2.5-flash').trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 520,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Erro na API Gemini (${response.status}): ${errText.slice(0, 180)}`);
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
    if (!text) {
      throw new Error('A API Gemini retornou uma resposta vazia.');
    }
    return text;
  }

  if (aiConfig.provider === 'groq' || aiConfig.provider === 'openai-compatible') {
    const isGroq = aiConfig.provider === 'groq';
    const endpoint = isGroq
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : `${aiConfig.customEndpoint.trim().replace(/\/+$/, '')}/chat/completions`;

    if (isGroq && !aiConfig.apiKey.trim()) {
      throw new Error('Informe sua chave gratuita da Groq nas Configurações.');
    }
    if (!isGroq && !aiConfig.customEndpoint.trim()) {
      throw new Error('Informe a URL do endpoint compatível com OpenAI nas Configurações.');
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (aiConfig.apiKey.trim()) {
      headers.Authorization = `Bearer ${aiConfig.apiKey.trim()}`;
    }

    const model = (aiConfig.model || (isGroq ? 'llama-3.3-70b-versatile' : 'default')).trim();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.25,
        max_tokens: 520,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Erro na API de IA (${response.status}): ${errText.slice(0, 180)}`);
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim();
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
      return result.trim();
    } finally {
      session.destroy?.();
    }
  }

  throw new Error('Nenhum provedor de IA generativa configurado.');
}

function buildRepresentativeSample(doc: ReaderDocument, maxChars = 5500): string {
  const all = doc.paragraphs.map((p) => p.text).filter(Boolean);
  if (all.length === 0) return doc.title;

  const joined = all.join('\n\n');
  if (joined.length <= maxChars) return joined;

  const third = Math.floor(maxChars / 3);
  const start = joined.slice(0, third);
  const middleIdx = Math.floor(joined.length / 2 - third / 2);
  const middle = joined.slice(middleIdx, middleIdx + third);
  const end = joined.slice(joined.length - third);

  return `[INÍCIO]\n${start}\n\n[MEIO]\n${middle}\n\n[FIM]\n${end}`;
}

export async function generateDocumentContextProfile(
  doc: ReaderDocument,
  settings: AppSettings,
): Promise<DocumentContextProfile> {
  if (!hasUsableCloudAi(settings.aiConfig)) {
    return buildLocalContextProfile(doc.title, doc.paragraphs, doc.sourceLanguage);
  }

  const sample = buildRepresentativeSample(doc);
  const targetLangName = getLanguageByCode(doc.targetLanguageOverride || settings.defaultTargetLanguage).name;

  const systemPrompt =
    'Você é um assistente de leitura literária e técnica. Analise o texto enviado e responda APENAS com JSON válido (sem markdown, sem cercas ```), seguindo exatamente o formato: {"summary":"...","domain":"...","detectedLanguage":"pt|en|es|fr|de|it|...","keyTerms":[{"term":"...","meaning":"..."}]}.';

  const userPrompt = `Título: ${doc.title}
Idioma para escrever summary, domain e meanings: ${targetLangName}
Extraia até 7 termos ou expressões importantes cujo significado depende do contexto.

Amostra do documento:
${sample}`;

  const raw = await callGenerativeText(systemPrompt, userPrompt, settings.aiConfig);
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  const jsonSlice = jsonStart >= 0 && jsonEnd > jsonStart ? cleaned.slice(jsonStart, jsonEnd + 1) : cleaned;

  const parsed = JSON.parse(jsonSlice) as Partial<DocumentContextProfile>;

  return {
    summary: parsed.summary?.trim() || 'Resumo gerado por IA.',
    domain: parsed.domain?.trim() || 'Leitura geral',
    detectedLanguage: parsed.detectedLanguage?.trim() || doc.sourceLanguage,
    keyTerms: Array.isArray(parsed.keyTerms)
      ? parsed.keyTerms
          .filter((item) => item && typeof item.term === 'string' && typeof item.meaning === 'string')
          .slice(0, 8)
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
}> {
  const { doc, paragraphIndex, term, sentence, sourceLanguage, targetLanguage, literalTranslation, dictionary, settings } =
    params;

  // Check if a curated keyTerm in the document profile matches directly
  const matchingKeyTerm = doc.contextProfile?.keyTerms.find(
    (k) => k.term.toLowerCase() === term.trim().toLowerCase(),
  );

  // Use generative AI when configured
  if (hasUsableCloudAi(settings.aiConfig)) {
    const prevParagraph = doc.paragraphs[paragraphIndex - 1]?.text ?? '';
    const currentParagraph = doc.paragraphs[paragraphIndex]?.text ?? sentence;
    const nextParagraph = doc.paragraphs[paragraphIndex + 1]?.text ?? '';
    const srcLangName = getLanguageByCode(sourceLanguage).name;
    const tgtLangName = getLanguageByCode(targetLanguage).name;

    const systemPrompt =
      'Você é um tutor de leitura preciso e conciso. Explique o significado real da palavra ou expressão NO CONTEXTO fornecido, em no máximo 4 frases curtas e diretas. Não use saudações nem títulos longos.';

    const userPrompt = `Idioma de resposta: ${tgtLangName}
Idioma original do texto: ${srcLangName}
Documento: "${doc.title}"
${doc.contextProfile?.domain ? `Domínio/tema: ${doc.contextProfile.domain}` : ''}
${doc.contextProfile?.summary ? `Resumo geral: ${doc.contextProfile.summary}` : ''}

Termo selecionado: "${term}"
${literalTranslation ? `Tradução isolada: "${literalTranslation}"` : ''}
Frase exata: "${sentence}"

Trecho ao redor:
${prevParagraph ? `[Antes] ${prevParagraph.slice(-380)}\n` : ''}[Atual] ${currentParagraph}
${nextParagraph ? `[Depois] ${nextParagraph.slice(0, 380)}` : ''}

Explique:
1. O que "${term}" significa exatamente neste trecho.
2. Se difere do sentido literal ou comum (ex.: expressão idiomática, falso cognato, termo técnico), aponte o motivo.
3. Dê 1 ou 2 equivalentes naturais em ${tgtLangName}.`;

    const explanation = await callGenerativeText(systemPrompt, userPrompt, settings.aiConfig);
    return {
      explanation,
      origin: 'ai',
      providerLabel: getAiProviderLabel(settings.aiConfig),
      sentenceTranslation: null,
    };
  }

  // Free smart mode without API key: combine sentence translation + dictionary + document notes
  const sentenceResult =
    sourceLanguage !== targetLanguage
      ? await translateText(sentence, sourceLanguage, targetLanguage)
      : { translation: null, source: 'same-language' };

  const parts: string[] = [];

  if (matchingKeyTerm) {
    parts.push(`No contexto deste documento: ${matchingKeyTerm.meaning}.`);
  }

  if (sentenceResult.translation) {
    parts.push(`Tradução da frase inteira no contexto: "${sentenceResult.translation}"`);
  } else if (sourceLanguage === targetLanguage) {
    const firstDef = dictionary?.definitions[0]?.definition;
    if (firstDef) {
      parts.push(`Definição aplicada à frase "${sentence}": ${firstDef}`);
    } else {
      parts.push(`Termo analisado na frase: "${sentence}".`);
    }
  } else if (literalTranslation) {
    parts.push(`Tradução rápida: "${literalTranslation}". Ocorrendo na frase: "${sentence}".`);
  }

  if (!matchingKeyTerm && parts.length === 0) {
    parts.push(`Sem chave de IA configurada. Adicione uma chave gratuita do Google Gemini ou Groq em Ajustes para explicações contextuais profundas.`);
  } else {
    parts.push('Dica: para análises semânticas profundas com IA, configure uma chave gratuita (Gemini ou Groq) na aba Ajustes.');
  }

  return {
    explanation: parts.join('\n\n'),
    origin: 'local',
    providerLabel: 'Modo Gratuito Sem Chave',
    sentenceTranslation: sentenceResult.translation,
  };
}

export async function testAiConnection(settings: AppSettings): Promise<string> {
  if (!hasUsableCloudAi(settings.aiConfig)) {
    return 'Modo gratuito sem chave ativo (usa tradução de frase + dicionário + perfil local).';
  }
  const reply = await callGenerativeText(
    'Responda em uma única frase curta em português confirmando conexão.',
    'Diga apenas: Conexão com BalanceReader funcionando perfeitamente.',
    settings.aiConfig,
  );
  return reply;
}
