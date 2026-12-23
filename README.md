# Laboratório ProjectIA

Diário de bordo pessoal de exploração de engenharia de software e Inteligência Artificial na prática.

Cada experimento vive em uma pasta numerada e independente, com foco em entender **como cada peça funciona por baixo do capô** antes de adicionar novas camadas.

---

## Projetos do Laboratório

| Pasta | Projeto | Stack | Status |
| :--- | :--- | :--- | :--- |
| `01-pulse-timer/` | **BalanceTimer v1.1.0** — Timer universal programável por blocos (treinos, luta, Pomodoro e rotinas customizadas) | React Native + Expo SDK 58 (TypeScript) | **v1.1.0 pronta (Etapas 1–7 + anel giratório + flags de segundo plano)** |
| `02-balance-reader/` | **BalanceReader v2.0.0** — Leitor inteligente com PDF original clicável, memória da obra, chat contextual com IA, capítulos e Ctrl+F (Web PWA + Android) | React + TypeScript + Vite + PWA + Capacitor 7 | **v2.0.0 pronta (PDF v2, Chat IA, Capítulos, Auto-hide, Ícone próprio)** |

---

## 01-pulse-timer — Arquitetura e Roadmap

### Pilares Arquiteturais
1. **Blocos Flexíveis → Compilador de Linha do Tempo:** permite tanto configuração rápida (`X séries × Z exercícios`) quanto rotinas compostas por blocos e tempos individuais. Antes de iniciar, tudo é compilado em uma lista linear de intervalos.
2. **Motor por Timestamp Real:** o tempo restante é calculado usando o relógio do sistema (`Date.now()`), evitando atrasos quando o app vai para segundo plano.
3. **Áudio Cooperativo por Evento:** 7 sons embutidos (`.wav`) + importação de `.mp3`/`.wav` do celular + contagem 3-2-1, configurados com `interruptionMode: 'duckOthers'` para tocar por cima do Spotify sem pausar a música.
4. **Offline-First & Backup JSON:** rotinas, preferências e biblioteca de sons customizados salvos localmente (`AsyncStorage` + `expo-file-system`), com exportar/importar JSON (`expo-sharing` + `expo-document-picker`).
5. **Temas Personalizáveis:** `Escuro Alto Contraste` (padrão), `Minimalista Claro` (ideal para Pomodoro) e `Tela Colorida` (fundo inteiro muda com a fase + contraste automático), com cores editáveis por fase.

### Roadmap da Fase 1
- [x] **Etapa 1 — Setup & Navegação:** projeto Expo TypeScript, tema escuro de alto contraste, 4 abas principais (`Rotinas`, `Cronômetro`, `Histórico`, `Ajustes`) + tela `Editor` em pilha nativa (*stack*).
- [x] **Etapa 2 — Motor do Timer:** compilador de blocos → linha do tempo linear e hook `useIntervalTimer` com precisão por timestamp (`Date.now()`) + modal de linha do tempo com salto direto.
- [x] **Etapa 3 — Áudio & Sons Customizados:** 7 sons sintetizados (`.wav`), `expo-audio` com modo cooperativo (`duckOthers`), bips 3-2-1 e importação de `.mp3`/`.wav` persistidos no dispositivo.
- [x] **Etapa 4 — Editor & Salvamento Offline:** editor completo por blocos/exercícios (com atalho de aplicar tempo a todos e sons por rotina), CRUD completo de rotinas, persistência offline (`AsyncStorage`) e backup JSON (exportar/importar).
- [x] **Etapa 5 — Configurações & Temas:** `expo-keep-awake` (tela sempre acesa), pausa/continuação em segundo plano (`AppState`), vibração (`expo-haptics`), temas dinâmicos e seletor de cores por fase.

- [x] **Etapa 6 — Histórico Editável:** registro automático de sessões concluídas, opção de salvar sessão parcial ao zerar, resumo por período/categoria (incluindo contador de Pomodoros) e modal para criar, editar, marcar como *"Não feito"* ou excluir registros.
- [x] **Etapa 7 — Timer na Barra de Notificações + Alertas em Segundo Plano:** notificação fixa mostrando fase, horário exato de término e próxima etapa, além de agendamento nativo de alertas com os 7 sons `.wav` embutidos ao usar outros apps (`expo-notifications`).

### Fase 2 (Próximo Passo — Laboratório de IA)
- [ ] Gerador de rotinas por texto/voz com *Structured Outputs* (JSON Schema) convertendo frases naturais direto no formato `Routine` do app.

---

### Mapa de Arquivos (`01-pulse-timer/`)
- `App.tsx` — raiz do app (`SafeAreaProvider`, `AppProvider`, `NavigationContainer` e `StatusBar` reativa ao tema).
- `scripts/generate-sounds.mjs` — gerador dos 7 sons sintéticos `.wav` (zero dependências externas).
- `app.json` & `eas.json` — identidade Android (`com.artvi.pulsetimer`), ícone customizado e receita para gerar o `.apk` na nuvem da Expo (`preview`).
- `assets/icon.png` & `assets/android-icon-foreground.png` — ícone oficial **BalanceTimer** `1024×1024` (cronômetro compacto com botão superior em destaque, botão lateral 2h, anel esmeralda e **ampulheta inclinada ~30°** com areia verde sobre `#0B0E14`).
- `assets/sounds/` — `beep_short.wav`, `beep_go.wav`, `whistle.wav`, `boxing_bell.wav`, `gong.wav`, `soft_chime.wav`, `finish_fanfare.wav`.
- `src/types/models.ts` — modelos TypeScript (`Routine`, `RoutineBlock`, `TimelineStep`, `SoundAsset`, `AppSettings`, `BackupPayload`).
- `src/data/defaultRoutines.ts` — configurações padrão + 4 rotinas prontas (*Teste Rápido Demo*, *HIIT 4×5*, *Boxe 6 Rounds*, *Pomodoro Clássico*).
- `src/engine/timelineCompiler.ts` — compilador de blocos → linha do tempo linear + formatadores.
- `src/engine/useIntervalTimer.ts` — hook do cronômetro preciso por `Date.now()` + `AppState` + `expo-keep-awake` + `expo-haptics`.
- `src/audio/soundEngine.ts` — motor `expo-audio` com cache de players, mixagem com Spotify (`duckOthers`) e importação de `.mp3`/`.wav`.
- `modules/live-timer-notification/` — módulo nativo local Android (Kotlin) usando `setUsesChronometer(true)` + `setChronometerCountDown(true)` para contagem regressiva **ao vivo** na barra de notificações.
- `src/notifications/timerNotifications.ts` — integra o módulo nativo de contagem ao vivo (fallback para Expo Go) + canais Android por som `.wav` e agendamento de alertas em segundo plano (`expo-notifications`).
- `src/storage/appStorage.ts` — persistência offline (`AsyncStorage`) de rotinas, histórico, ajustes e sons + backup JSON (`expo-file-system` + `expo-sharing` + `expo-document-picker`).
- `src/context/AppContext.tsx` — estado global hidratado e sincronizado com o armazenamento offline.
- `src/theme/colors.ts` & `src/theme/themeResolver.ts` — paletas escura/clara, cores por fase e cálculo de contraste automático.
- `src/components/CircularTimerRing.tsx` — anel circular animado em SVG (`react-native-svg`) com ponteiro luminoso girando no sentido horário.
- `src/components/DurationInput.tsx` — inputs reutilizáveis de **Minutos + Segundos** e numéricos que permitem limpar o campo livremente durante a digitação.
- `src/navigation/RootTabs.tsx` — navegador raiz combinando `MainTabs` (4 abas) + `Editor` em pilha nativa (`native-stack`).
- `src/screens/` — `RoutinesScreen.tsx`, `TimerScreen.tsx`, `HistoryScreen.tsx`, `EditorScreen.tsx`, `SettingsScreen.tsx`.

---

## 02-balance-reader — Arquitetura e Roadmap

### Pilares Arquiteturais
1. **100% Client-Side & Custo R$ 0:** biblioteca, progresso, vocabulário e cache de traduções vivem no **IndexedDB** (`idb`) do próprio aparelho, com backup JSON exportável/importável.
2. **Importação Multi-formato no Cliente:** parsers locais para `.txt`, `.md`, `.epub` (`jszip` + `DOMParser`), `.pdf` (`pdfjs-dist` com worker local) e texto colado, convertendo tudo para modo leitura fluido.
3. **Inspetor Adaptativo e Configurável:** mesmo componente em **Gaveta Inferior em 2 estágios** (mobile), **Janela Flutuante** com CSS Anchor Positioning + fallback JS (desktop) e **Tela Dividida** com histórico da sessão. Seções ativáveis e reordenáveis nas configurações.
4. **Idiomas em 2 Níveis:** idioma materno padrão global + sobrescrita individual por arquivo (incluindo modo *mesmo idioma* para textos técnicos/complexos).
5. **IA Contextual em 2 Camadas (Gratuita):** perfil de contexto do documento + envio apenas do trecho local ao clicar na palavra, com cache permanente. Suporta modo gratuito sem chave, Gemini (chave grátis), Groq (chave grátis), Chrome AI local e endpoint customizado.

### Roadmap v2.0.0
- [x] **Etapa 1 — Setup Universal, PWA & Capacitor:** Vite + React + TypeScript + `vite-plugin-pwa` + `capacitor.config.ts` + workflow GitHub Actions `.apk`.
- [x] **Etapa 2 — Modelos, Demos & IndexedDB v2:** 3 textos de demonstração (EN, ES e PT técnico), storage offline de blobs PDF, chats e backup JSON.
- [x] **Etapa 3 — PDF v2 & Índice Contextual:** 2 colunas, limpeza de cabeçalhos/rodapés, PDF original clicável, capítulos reais, busca `Ctrl+F` e menções anteriores sem spoilers.
- [x] **Etapa 4 — Camada Instantânea, IA Profunda & Chat:** explicação adaptada (personagem / jargão / poesia / idioma), leitura automática no upload, chat contextual com citações e onboarding de token para leigos.
- [x] **Etapa 5 — Leitura Imersiva & Ícone Oficial:** auto-hide de cabeçalho/rodapé ao rolar no celular, barra de progresso fina, ícones PWA/Android e splash screens personalizados.
- [x] **Etapa 6 — Integração Android & Verificação:** build de produção, sincronização Capacitor e smoke test.

### Mapa de Arquivos (`02-balance-reader/`)
- `capacitor.config.ts` & `vite.config.ts` — configuração PWA + Capacitor (`com.artvi.balancereader`).
- `src/types/models.ts` — contratos TypeScript do app.
- `src/data/` — `languages.ts`, `defaultSettings.ts`, `sampleDocuments.ts`.
- `src/storage/db.ts` — persistência IndexedDB, cache de consultas e backup JSON.
- `src/engine/` — `textProcessor.ts` e `fileParser.ts`.
- `src/services/` — `lookupService.ts` e `aiService.ts`.
- `src/context/AppContext.tsx` — estado global sincronizado com IndexedDB.
- `src/components/` — `NavShell.tsx`, `WordInspectorContent.tsx`.
- `src/views/` — `LibraryView.tsx`, `ReaderView.tsx`, `VocabularyView.tsx`, `SettingsView.tsx`.
- `src/styles/` — `theme.css`, `app.css`.
