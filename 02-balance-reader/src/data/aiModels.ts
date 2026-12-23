import type { AiProviderMode } from '../types/models';

export interface AiModelPreset {
  id: string;
  label: string;
  badge?: string;
  description: string;
}

export const PROVIDER_MODELS: Record<AiProviderMode, AiModelPreset[]> = {
  'free-smart': [],
  'chrome-ai': [],
  gemini: [
    {
      id: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      badge: 'Recomendado',
      description: 'Equilíbrio ideal entre velocidade e qualidade para livros, poesia e textos técnicos.',
    },
    {
      id: 'gemini-2.5-flash-lite',
      label: 'Gemini 2.5 Flash-Lite',
      badge: 'Maior cota grátis',
      description: 'Mais leve e econômico — ótimo quando você clica em muitas palavras por dia.',
    },
    {
      id: 'gemini-2.0-flash',
      label: 'Gemini 2.0 Flash',
      badge: 'Estável',
      description: 'Ótima compatibilidade e respostas rápidas em praticamente qualquer conta gratuita.',
    },
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      badge: 'Profundo',
      description: 'Análises literárias, filosóficas e técnicas mais detalhadas (cota gratuita menor).',
    },
  ],
  groq: [
    {
      id: 'llama-3.3-70b-versatile',
      label: 'Llama 3.3 70B',
      badge: 'Recomendado',
      description: 'Excelente qualidade em português e muito rápido na Groq.',
    },
    {
      id: 'llama-3.1-8b-instant',
      label: 'Llama 3.1 8B Instant',
      badge: 'Ultrarrápido',
      description: 'Respostas instantâneas com limite diário muito generoso.',
    },
    {
      id: 'meta-llama/llama-4-scout-17b-16e-instruct',
      label: 'Llama 4 Scout 17B',
      badge: 'Novo',
      description: 'Modelo moderno da Meta com boa interpretação contextual.',
    },
    {
      id: 'qwen/qwen3-32b',
      label: 'Qwen 3 32B',
      badge: 'Análise',
      description: 'Muito forte para textos técnicos, acadêmicos e explicações passo a passo.',
    },
  ],
  openrouter: [
    {
      id: 'openrouter/free',
      label: 'Auto Grátis (OpenRouter)',
      badge: 'Recomendado',
      description: 'Escolhe automaticamente um modelo gratuito ativo na hora (evita erro de modelo fora do ar).',
    },
    {
      id: 'google/gemma-3-27b-it:free',
      label: 'Gemma 3 27B',
      badge: 'Grátis',
      description: 'Modelo aberto do Google muito bom para explicações e leitura.',
    },
    {
      id: 'meta-llama/llama-3.3-70b-instruct:free',
      label: 'Llama 3.3 70B',
      badge: 'Grátis',
      description: 'Excelente compreensão de texto e nuances em português e inglês.',
    },
    {
      id: 'deepseek/deepseek-chat-v3-0324:free',
      label: 'DeepSeek V3',
      badge: 'Grátis',
      description: 'Forte em lógica, artigos técnicos e traduções naturais.',
    },
    {
      id: 'qwen/qwen3-32b:free',
      label: 'Qwen 3 32B',
      badge: 'Grátis',
      description: 'Ótimo desempenho multilíngue e em vocabulário acadêmico.',
    },
  ],
  'openai-compatible': [
    {
      id: 'llama3.2',
      label: 'Llama 3.2 (Ollama)',
      badge: 'Local',
      description: 'Modelo leve e rápido para rodar localmente no Ollama.',
    },
    {
      id: 'qwen2.5',
      label: 'Qwen 2.5 (Ollama)',
      badge: 'Local',
      description: 'Boa qualidade em português e inglês para uso local.',
    },
    {
      id: 'gemma3',
      label: 'Gemma 3 (Ollama)',
      badge: 'Local',
      description: 'Excelente para explicações curtas e leitura offline.',
    },
  ],
};

export function getDefaultModelForProvider(provider: AiProviderMode): string {
  return PROVIDER_MODELS[provider][0]?.id ?? '';
}

function modelBelongsToProvider(provider: AiProviderMode, modelId: string): boolean {
  const clean = modelId.trim().toLowerCase();
  if (!clean) return false;
  if (PROVIDER_MODELS[provider].some((m) => m.id.toLowerCase() === clean)) {
    return true;
  }
  // Prevent cross-provider leakage (e.g. Gemini model sent to Groq or vice versa)
  if (provider === 'gemini') return clean.startsWith('gemini') || clean.startsWith('gemma');
  if (provider === 'groq') return !clean.startsWith('gemini-2') && !clean.endsWith(':free') && clean !== 'openrouter/free';
  if (provider === 'openrouter') return clean.includes('/') || clean === 'openrouter/free';
  return true;
}

export function resolveEffectiveModel(provider: AiProviderMode, savedModel: string): string {
  const clean = (savedModel ?? '').trim();
  if (clean && modelBelongsToProvider(provider, clean)) {
    return clean;
  }
  return getDefaultModelForProvider(provider);
}
