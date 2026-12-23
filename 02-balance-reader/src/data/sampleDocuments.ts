import type { DocumentChapter, DocumentEntity, ReaderDocument } from '../types/models';

const now = Date.now();

function makeDoc(params: {
  id: string;
  title: string;
  author: string;
  sourceLanguage: string;
  targetLanguageOverride: string | null;
  genre: string;
  domain: string;
  summary: string;
  charactersOrEntities: DocumentEntity[];
  keyTerms: Array<{ term: string; meaning: string }>;
  rawParagraphs: Array<{ text: string; isHeading?: boolean }>;
  createdOffsetMs: number;
}): ReaderDocument {
  const {
    id,
    title,
    author,
    sourceLanguage,
    targetLanguageOverride,
    genre,
    domain,
    summary,
    charactersOrEntities,
    keyTerms,
    rawParagraphs,
    createdOffsetMs,
  } = params;

  const paragraphs = rawParagraphs.map((item, index) => ({
    id: `${id}-p-${index}`,
    index,
    text: item.text,
    isHeading: item.isHeading,
  }));

  const chapters: DocumentChapter[] = paragraphs
    .filter((p) => p.isHeading)
    .map((p, idx) => ({
      id: `${id}-ch-${idx}`,
      title: p.text,
      paragraphIndex: p.index,
      level: idx === 0 ? 1 : 2,
    }));

  const wordCount = paragraphs.reduce((acc, p) => acc + p.text.split(/\s+/).filter(Boolean).length, 0);

  return {
    id,
    title,
    author,
    format: 'paste',
    fileName: `${id}.txt`,
    sourceLanguage,
    targetLanguageOverride,
    paragraphs,
    chapters,
    hasOriginalPdf: false,
    wordCount,
    lastParagraphIndex: 0,
    progressPercent: 0,
    contextProfile: {
      summary,
      genre,
      domain,
      detectedLanguage: sourceLanguage,
      charactersOrEntities,
      keyTerms,
      generatedBy: 'local',
      updatedAt: now - createdOffsetMs,
    },
    createdAt: now - createdOffsetMs,
    updatedAt: now - createdOffsetMs,
  };
}

export const SAMPLE_DOCUMENTS: ReaderDocument[] = [
  makeDoc({
    id: 'sample-english-idioms',
    title: 'The Art of Reading Between the Lines',
    author: 'BalanceReader Demo',
    sourceLanguage: 'en',
    targetLanguageOverride: 'pt',
    genre: 'Ensaio',
    domain: 'Leitura crítica e expressões idiomáticas',
    summary:
      'Texto introdutório em inglês criado para testar palavras polissêmicas e expressões idiomáticas cujo significado muda conforme o contexto.',
    charactersOrEntities: [
      {
        name: 'project manager',
        role: 'Exemplo fictício',
        details: 'Usada no segundo capítulo para demonstrar o sentido figurado de "bank on" e "bear in mind".',
      },
      {
        name: 'team leader',
        role: 'Exemplo fictício',
        details: 'Aparece na comparação sobre "takes charge of a crisis" (assumir responsabilidade).',
      },
    ],
    keyTerms: [
      { term: 'break down', meaning: 'desmontar / explicar em partes menores (não quebrar fisicamente)' },
      { term: 'bank on', meaning: 'contar com / confiar plenamente (não ir ao banco)' },
      { term: 'charge', meaning: 'responsabilidade ou acusação, dependendo da frase' },
      { term: 'bear in mind', meaning: 'ter em mente / considerar' },
      { term: 'silver bullet', meaning: 'solução mágica e simples para um problema complexo' },
    ],
    rawParagraphs: [
      { text: 'The Art of Reading Between the Lines', isHeading: true },
      {
        text: 'Most readers assume that knowing the dictionary definition of every word is enough to master a foreign book. Yet real prose rarely plays by simple rules. A skilled writer expects you to break down dense ideas and notice when an everyday verb suddenly carries a figurative weight.',
      },
      { text: '1. Figurative Expressions', isHeading: true },
      {
        text: 'Consider a project manager who says she cannot bank on a tight deadline when the core software still needs testing. A literal translation might mention a financial institution, which makes no sense in the paragraph. Once you bear in mind the surrounding scene, the expression reveals its true meaning: to rely on something with confidence.',
      },
      { text: '2. Words That Shift Meaning', isHeading: true },
      {
        text: 'Even single words shift quietly across paragraphs. In a courtroom drama, a charge is an official accusation. In a physics chapter, it describes an electrical property. At a hotel desk, it becomes a fee on your bill. And when a team leader takes charge of a crisis, she accepts responsibility and guides everyone forward.',
      },
      {
        text: 'Many language apps promise a silver bullet for fluency, claiming you only need to memorize isolated flashcards. In practice, context is the quiet teacher that turns passive vocabulary into genuine comprehension. Click any word above — or use the arrows in the panel to expand into an expression like "break down" or "silver bullet" — to see how the meaning adapts.',
      },
    ],
    createdOffsetMs: 3600_000 * 3,
  }),
  makeDoc({
    id: 'sample-spanish-false-friends',
    title: 'Falsos Amigos en la Oficina',
    author: 'BalanceReader Demo',
    sourceLanguage: 'es',
    targetLanguageOverride: 'pt',
    genre: 'Crônica',
    domain: 'Falsos cognatos espanhol–português',
    summary:
      'História leve em espanhol acompanhando o primeiro dia de Elena em Madrid, repleta de falsos cognatos (palavras parecidas com o português, mas com sentidos diferentes).',
    charactersOrEntities: [
      {
        name: 'Elena',
        role: 'Protagonista',
        details:
          'Chegou pela primeira vez ao seu novo escritório em Madrid. Achou que seria fácil entender espanhol pela semelhança com o português, mas descobriu vários falsos amigos logo no primeiro dia.',
      },
      {
        name: 'equipo de Lisboa',
        role: 'Colegas remotos',
        details: 'Time com quem Elena precisou combinar ("acordar") um novo horário durante a tarde.',
      },
    ],
    keyTerms: [
      { term: 'oficina', meaning: 'escritório (não oficina mecânica)' },
      { term: 'exquisito', meaning: 'delicioso, refinado ou admirável (não estranho)' },
      { term: 'contestar', meaning: 'responder a uma pergunta ou mensagem' },
      { term: 'acordar', meaning: 'combinar / entrar em acordo (não despertar do sono)' },
      { term: 'largo', meaning: 'comprido / extenso (não largo em largura)' },
    ],
    rawParagraphs: [
      { text: 'Falsos Amigos en la Oficina', isHeading: true },
      {
        text: 'Cuando Elena llegó por primera vez a su nueva oficina en Madrid, pensó que todo sería fácil porque entendía casi todas las palabras. Sin embargo, antes del mediodía ya había descubierto que el parecido entre idiomas es una trampa elegante.',
      },
      { text: 'La Pausa del Mediodía', isHeading: true },
      {
        text: 'Durante la pausa, un compañero le recomendó un plato exquisito en la cafetería de la esquina. Elena dudó durante un segundo, pero al probar la sopa comprendió el verdadero sentido de la palabra: algo delicioso y de sabor refinado.',
      },
      { text: 'La Tarde en Madrid', isHeading: true },
      {
        text: 'Por la tarde tuvo que contestar decenas de correos y acordar un nuevo horario con el equipo de Lisboa. Aunque el proyecto tenía un camino largo por delante, el grupo decidió avanzar paso a paso y celebrar cada pequeño avance.',
      },
      {
        text: 'Al final del día, Elena comprendió que leer con atención al contexto evita malentendidos divertidos y hace que cada idioma revele su música propia.',
      },
    ],
    createdOffsetMs: 3600_000 * 2,
  }),
  makeDoc({
    id: 'sample-portuguese-complex',
    title: 'Epistemologia e Revoluções Científicas',
    author: 'BalanceReader Demo',
    sourceLanguage: 'pt',
    targetLanguageOverride: 'pt',
    genre: 'Texto técnico / Filosófico',
    domain: 'Filosofia da ciência — leitura de jargões no idioma nativo',
    summary:
      'Texto conceitual em português para testar compreensão de termos técnicos e jargões no mesmo idioma, sem depender apenas de tradução literal.',
    charactersOrEntities: [
      {
        name: 'ciência normal',
        role: 'Conceito estrutural',
        details: 'Período em que os pesquisadores trabalham dentro de um paradigma consolidado, aplicando filtros como a falseabilidade.',
      },
      {
        name: 'paradigma',
        role: 'Conceito central',
        details: 'Modelo compartilhado que define quais perguntas são válidas e quais instrumentos servem como prova científica.',
      },
    ],
    keyTerms: [
      { term: 'epistemologia', meaning: 'estudo crítico sobre como o conhecimento científico é construído, justificado e validado' },
      { term: 'paradigma', meaning: 'modelo compartilhado de problemas, métodos e teorias que orienta uma comunidade científica' },
      { term: 'falseabilidade', meaning: 'critério segundo o qual uma hipótese precisa poder ser testada e eventualmente refutada por experimentos' },
      { term: 'anomalia', meaning: 'resultado experimental persistente que resiste às explicações do modelo vigente' },
      { term: 'incomensurabilidade', meaning: 'dificuldade de comparar diretamente teorias que usam os mesmos termos com significados estruturalmente distintos' },
    ],
    rawParagraphs: [
      { text: 'Epistemologia e Revoluções Científicas', isHeading: true },
      {
        text: 'No debate contemporâneo da epistemologia, a ciência raramente avança como uma linha reta de descobertas cumulativas. Em vez disso, comunidades de pesquisadores trabalham dentro de um paradigma compartilhado que define quais perguntas são legítimas e quais instrumentos contam como prova.',
      },
      { text: 'Ciência Normal e Testes', isHeading: true },
      {
        text: 'Ao longo da chamada ciência normal, a falseabilidade funciona como um filtro rigoroso: hipóteses precisam se expor ao risco de errar diante dos experimentos. Contudo, mesmo teorias bem estabelecidas acumulam pequenas discrepâncias que, no início, são tratadas como meras exceções.',
      },
      { text: 'Crise e Mudança de Paradigma', isHeading: true },
      {
        text: 'Quando uma anomalia persiste e se multiplica, o consenso entra em crise. Surge então uma teoria rival capaz de reorganizar os fatos sob novas premissas conceituais. É nesse momento delicado que aparece o problema da incomensurabilidade: defensores do modelo antigo e do novo podem usar as mesmas palavras — como "massa" ou "espaço" — com significados estruturalmente distintos.',
      },
      {
        text: 'Ler um texto complexo exige reconhecer que termos técnicos carregam a história inteira de uma disciplina. Clique em qualquer conceito acima para consultar sua explicação didática e o papel exato que ele cumpre no argumento.',
      },
    ],
    createdOffsetMs: 3600_000,
  }),
];
