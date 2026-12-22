# BalanceReader v1.0.0

Leitor inteligente para **Web (PWA)** e **Android (Capacitor)** focado em leitura em idiomas estrangeiros e textos complexos/técnicos.

Ao clicar em qualquer palavra ou expandir uma expressão (`← expandir` / `expandir →`), o app exibe:
- **Tradução direta** no topo (com idioma padrão global ou personalizado **por arquivo**).
- **Definição por contexto (IA)** levando em conta o perfil do documento e o trecho ao redor.
- **Definição de dicionário** (Free Dictionary API / Wiktionary).
- **Wikipédia** (resumo inline + link direto).
- **Busca na web** no motor configurado (Google, DuckDuckGo, Bing, Perplexity ou Wikipédia).
- **Pronúncia em áudio (TTS)** e **Vocabulário salvo** com exportação para Anki (`.tsv`).

---

## Como rodar na Web

```bash
npm install
npm run dev
```

Build de produção (gera `dist/` com PWA e service worker):

```bash
npm run build
npm run preview
```

---

## Como publicar o site gratuitamente

Qualquer host estático gratuito funciona (custo **R$ 0**):

- **Vercel** ou **Netlify**: conecte o repositório, defina Build Command `npm run build` e Output Directory `dist`.
- **Cloudflare Pages**: mesmo esquema (`npm run build` → `dist`).

Como os livros, progresso, vocabulário e cache ficam salvos no **IndexedDB do próprio dispositivo**, não há custo de banco de dados ou armazenamento em servidor.

---

## Como gerar o app Android (.apk) com Capacitor

### Opção 1 — Pela nuvem com GitHub Actions (sem Android Studio)

Este projeto já inclui um workflow pronto que compila o `.apk` gratuitamente no GitHub:

- **Se o repositório for apenas `02-balance-reader/`:** `.github/workflows/build-android.yml`
- **Se o repositório for a pasta `ProjectIA/` (monorepo):** `../.github/workflows/balance-reader-android.yml`

Passo a passo:
1. Suba o código para a branch `main` (ou `master`) no GitHub.
2. Abra a aba **Actions** no repositório (o build inicia automaticamente ou clique em **Run workflow**).
3. Quando concluir, entre na execução e baixe o artefato **`BalanceReader-Android-APK`** (`BalanceReader-debug.apk`).
4. Transfira o `.apk` para o celular Android e instale.

### Opção 2 — Localmente com Android Studio

O projeto Android já está configurado em `capacitor.config.ts` e na pasta `android/`:

```bash
npm run build
npx cap sync
npx cap open android
```

No **Android Studio**, basta aguardar o Gradle sincronizar e usar **Build → Build Bundle(s) / APK(s) → Build APK(s)** (ou rodar direto em um celular conectado via USB).

Sempre que alterar o código Web, execute `npm run build` e depois `npx cap sync` para atualizar o app Android.

---

## Como funciona a IA gratuita

O BalanceReader oferece 5 modos em **Ajustes → Inteligência Artificial**:

1. **Gratuito sem chave (padrão):** usa tradução da frase inteira no contexto + definições de dicionário + perfil local do documento. Zero configuração e custo R$ 0.
2. **Google Gemini (chave grátis — recomendado):** gere uma chave gratuita em [Google AI Studio](https://aistudio.google.com/app/apikey) e cole em Ajustes. A chave fica salva apenas no seu aparelho.
3. **Groq / Llama 3.3 (chave grátis e rápida):** gere uma chave gratuita em [Groq Console](https://console.groq.com/keys).
4. **Chrome AI Local (Gemini Nano):** usa o modelo embutido do navegador quando disponível.
5. **Endpoint customizado compatível com OpenAI:** ideal para apontar para um proxy gratuito (Cloudflare Worker / Vercel Function) ou para o **Ollama** rodando localmente.

---

## Arquitetura do Projeto

- `src/types/models.ts` — contratos TypeScript (`ReaderDocument`, `AppSettings`, `VocabularyEntry`, `WordLookupResult`, `BackupPayload`).
- `src/data/` — idiomas suportados, motores de busca, configurações padrão e 3 textos de demonstração (inglês, espanhol e português técnico).
- `src/storage/db.ts` — persistência offline em IndexedDB (`idb`) para biblioteca, vocabulário, cache de consultas e backup JSON.
- `src/engine/textProcessor.ts` — divisão em parágrafos, detecção heurística de idioma, tokenização Unicode, extração de frase e perfil local de contexto.
- `src/engine/fileParser.ts` — leitores 100% client-side para `.txt`, `.md`, `.epub` (`jszip` + `DOMParser`) e `.pdf` (`pdfjs-dist` com worker local).
- `src/services/lookupService.ts` — tradução rápida (Chrome Translator API → MyMemory), dicionário (Free Dictionary / Wiktionary), Wikipédia e TTS (`speechSynthesis`).
- `src/services/aiService.ts` — análise do contexto do documento e explicação contextual da palavra com suporte a Gemini, Groq, Chrome AI, endpoint customizado e modo gratuito sem chave.
- `src/components/` — `NavShell.tsx` e `WordInspectorContent.tsx` (reutilizado nos 3 modos: janela flutuante, tela dividida e gaveta inferior mobile).
- `src/views/` — `LibraryView.tsx`, `ReaderView.tsx`, `VocabularyView.tsx` e `SettingsView.tsx`.
- `src/styles/` — `theme.css` (Sistema, Claro, Sépia, Escuro, AMOLED) e `app.css` (layout responsivo, safe areas e anchor positioning com fallback).
