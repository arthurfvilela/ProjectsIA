# BalanceReader v2.4.0

Leitor inteligente disponível em **3 formatos a partir do mesmo código**: **Site Web (PWA)**, **App Android (Capacitor)** e **Extensão Chrome/Edge (Manifest V3 + Side Panel)**.

### Principais recursos (v2.4.0)
- **Otimização Profunda de Tokens (~75%–85% de economia):** desativa *thinking tokens* em modelos Gemini 2.5 Flash/Flash-Lite (com fallback automático seguro), reduz a leitura inicial por provedor (`7k` na Groq / `12k` no Gemini), enxuga o prompt por palavra e blinda `WordInspectorContent` / `ImageInspectorContent` contra requisições duplicadas ou re-disparos no scroll.
- **Histórico de Consumo de Tokens por Modelo:** painel ao vivo em **Ajustes → IA** mostrando consumo **hoje**, **total acumulado**, **por modelo** (entrada, saída e raciocínio), botão **Zerar contador**, **Modo econômico** e opção de leitura automática no upload.
- **Extensão Chrome / Edge (`npm run build:extension`):** painel lateral oficial (`sidePanel`) que funciona em qualquer artigo ou site sem baixar arquivo — basta selecionar uma palavra ou clicar com o botão direito numa imagem (ou usar o botão de captura de tela). Em **PDFs abertos no navegador**, um clique abre o arquivo direto no BalanceReader embutido (sem reimportar PDFs já salvos).
- **Imagens no Modo Leitura + Análise Multimodal com IA:** preserva imagens em **EPUB**, **Markdown** e imagens embutidas de **PDF** (IndexedDB v3, custo R$ 0). Clique em qualquer imagem — ou use **Recortar figura (IA)** no **Modo PDF Original** para selecionar qualquer gráfico, tabela ou equação — e faça perguntas diretamente sobre ela com **Gemini**, **Groq (Llama 4 Scout)** ou **OpenRouter**.
- **Botão “Aprofundar no Chat com IA” reposicionado:** agora aparece logo abaixo de **Explicação no Contexto** (entre ela e **Definição**).
- **Seletor Intuitivo de Modelos IA:** catálogo pronto com badges (`Recomendado`, `Maior cota grátis`, `Estável`, `Ultrarrápido`) para **Gemini**, **Groq**, **OpenRouter** e **Ollama**, botão **Atualizar** para puxar os modelos liberados na sua conta, proteção contra modelo vazio/trocado entre provedores e auto-fallback se um modelo estiver indisponível.
- **Barra Lateral Acoplada no Desktop (Web) sem blur:** clicar numa palavra ou em **Perguntar à IA** abre uma barra lateral limpa ao lado do texto (com abas `Palavra` | `Chat IA`), sem escurecer nem borrar a leitura. Clicar em citações `§N` rola o texto à esquerda mantendo o chat aberto.
- **PDF Inteligente + Modo Original Fiel:** parser v2 com detecção automática de 2 colunas, remoção de cabeçalhos/rodapés repetitivos, reconstrução de parágrafos e **alternância instantânea para o PDF original** (com palavras clicáveis sobre a página real).
- **Explicação Real no Contexto (sem "mesmo idioma"):** em textos no mesmo idioma, a explicação didática de jargões e termos técnicos sobe automaticamente para o topo.
- **Memória da Obra (Personagens, Poesia e Referências Anteriores):** ao enviar um arquivo com token de IA configurado, o app lê automaticamente a obra e mapeia personagens, entidades e termos-chave. Ao clicar num nome ou palavra, mostra **aparições anteriores sem spoilers**.
- **Chat Integrado ao Livro ("Perguntar à IA"):** pesquise e tire dúvidas sobre o texto ou conceitos relacionados sem sair do app, com citações clicáveis (`§N`).
- **Leitura Profissional:** busca no texto (`Ctrl+F` / ícone de lupa, ignorando acentos), sumário de **Capítulos + slider de progresso**, botão **"Voltar para §N"** e **modo leitura imersivo no celular** (cabeçalho e rodapé recolhem ao rolar e voltam ao tocar numa palavra).
- **Onboarding de Token para Leigos:** botão **`O que é token?`**, cartões visuais de **Google Gemini**, **Groq** e **OpenRouter** com links diretos para gerar chave gratuita, passo a passo em 3 etapas e botões Colar/Mostrar.
- **Ícone e Splash Screen próprios** gerados para Web PWA e Android Launcher (Adaptive Icon + Round + Splash).

---

## Como rodar na Web

```bash
npm install
npm run dev
```

Build de produção:

```bash
npm run build
npm run preview
```

---

## Como gerar e instalar a Extensão Chrome / Edge

```bash
npm run build:extension
```

O build gera a pasta `dist-extension/` (100% separada de `dist/`):
1. Abra `chrome://extensions` (ou `edge://extensions`).
2. Ative **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e selecione a pasta `C:\Users\artvi\Documents\ProjectIA\02-balance-reader\dist-extension`.
4. *(Opcional, para abrir PDFs locais do PC):* clique em **Detalhes** na extensão e ative **Permitir acesso a URLs de arquivo**.

---

## Como gerar o app Android (.apk) com Capacitor

### Opção 1 — Pela nuvem com GitHub Actions (sem Android Studio)

- **Se o repositório for apenas `02-balance-reader/`:** `.github/workflows/build-android.yml`
- **Se o repositório for a pasta `ProjectIA/` (monorepo):** `../.github/workflows/balance-reader-android.yml`

Passo a passo:
1. Envie as alterações (`git add .`, `git commit`, `git push`) para a branch `main`.
2. Abra a aba **Actions** no repositório.
3. Quando concluir verde, baixe o artefato **`BalanceReader-Android-APK`** (`BalanceReader-debug.apk`).

### Opção 2 — Localmente com Android Studio

```bash
npm run build
npx cap sync
npx cap open android
```

---

## Provedores de IA gratuitos

Em **Ajustes → Inteligência Artificial**:
1. **Gratuito sem token (padrão):** busca local, referências anteriores, dicionário/Wiktionary (com fallback de busca), Wikipédia e tradução da frase inteira.
2. **Google Gemini (recomendado — grátis):** https://aistudio.google.com/apikey
3. **Groq / Llama 3.3 (ultrarrápido — grátis):** https://console.groq.com/keys
4. **OpenRouter (modelos grátis):** https://openrouter.ai/keys
5. **Chrome AI Local (Gemini Nano)** ou **Endpoint customizado (Ollama / proxy)**.

---

## Mapa de Arquivos

- `scripts/generate-icons.ps1` — gera ícones PWA, Android adaptive/round/launcher e splash screens a partir da arte mestre (`assets/icon-master.png`).
- `src/engine/contextIndex.ts` — extração de capítulos, busca de menções anteriores sem spoilers, busca `Ctrl+F` e recuperador BM25 para o chat.
- `src/engine/fileParser.ts` — parser PDF v2 (colunas, cabeçalhos, junção entre páginas + blob original), EPUB com capítulos reais, TXT e Markdown.
- `src/services/lookupService.ts` — tradução rápida, Free Dictionary + Wiktionary (com fallback MediaWiki search), Wikipédia e TTS.
- `src/services/aiService.ts` — análise automática da obra, explicação adaptada (personagem / jargão / poesia / idioma) e chat contextual com citações.
- `src/components/PdfOriginalViewer.tsx` — renderização fiel do PDF original com palavras clicáveis.
- `src/components/DocumentChatDrawer.tsx` — chat integrado ao documento com histórico persistido no IndexedDB.
- `src/components/WordInspectorContent.tsx` — inspetor com cartão de personagem, menções anteriores expansíveis e atalho para o chat.
- `src/views/` — `LibraryView.tsx`, `ReaderView.tsx`, `VocabularyView.tsx`, `SettingsView.tsx`.
