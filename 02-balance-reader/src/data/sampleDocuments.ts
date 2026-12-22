import type { ReaderDocument } from '../types/models';

const now = Date.now();

function makeDoc(
  id: string,
  title: string,
  author: string,
  sourceLanguage: string,
  targetLanguageOverride: string | null,
  domain: string,
  summary: string,
  keyTerms: Array<{ term: string; meaning: string }>,
  rawParagraphs: Array<{ text: string; isHeading?: boolean }>,
  createdOffsetMs: number,
): ReaderDocument {
  const paragraphs = rawParagraphs.map((item, index) => ({
    id: `${id}-p-${index}`,
    index,
    text: item.text,
    isHeading: item.isHeading,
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
    wordCount,
    lastParagraphIndex: 0,
    progressPercent: 0,
    contextProfile: {
      summary,
      domain,
      detectedLanguage: sourceLanguage,
      keyTerms,
      generatedBy: 'local',
      updatedAt: now - createdOffsetMs,
    },
    createdAt: now - createdOffsetMs,
    updatedAt: now - createdOffsetMs,
  };
}

export const SAMPLE_DOCUMENTS: ReaderDocument[] = [
  makeDoc(
    'sample-english-idioms',
    'The Art of Reading Between the Lines',
    'BalanceReader Demo',
    'en',
    'pt',
    'Ensaio sobre leitura crítica e expressões idiomáticas',
    'Texto introdutório em inglês criado para testar palavras polissêmicas e expressões idiomáticas cujo significado muda conforme o contexto.',
    [
      { term: 'break down', meaning: 'desmontar / explicar em partes menores (não quebrar fisicamente)' },
      { term: 'bank on', meaning: 'contar com / confiar plenamente (não ir ao banco)' },
      { term: 'charge', meaning: 'responsabilidade ou acusação, dependendo da frase' },
      { term: 'bear in mind', meaning: 'ter em mente / considerar' },
      { term: 'silver bullet', meaning: 'solução mágica e simples para um problema complexo' },
    ],
    [
      { text: 'The Art of Reading Between the Lines', isHeading: true },
      {
        text: 'Most readers assume that knowing the dictionary definition of every word is enough to master a foreign book. Yet real prose rarely plays by simple rules. A skilled writer expects you to break down dense ideas and notice when an everyday verb suddenly carries a figurative weight.',
      },
      {
        text: 'Consider a project manager who says she cannot bank on a tight deadline when the core software still needs testing. A literal translation might mention a financial institution, which makes no sense in the paragraph. Once you bear in mind the surrounding scene, the expression reveals its true meaning: to rely on something with confidence.',
      },
      {
        text: 'Even single words shift quietly across paragraphs. In a courtroom drama, a charge is an official accusation. In a physics chapter, it describes an electrical property. At a hotel desk, it becomes a fee on your bill. And when a team leader takes charge of a crisis, she accepts responsibility and guides everyone forward.',
      },
      {
        text: 'Many language apps promise a silver bullet for fluency, claiming you only need to memorize isolated flashcards. In practice, context is the quiet teacher that turns passive vocabulary into genuine comprehension. Click any word above — or use the arrows in the panel to expand into an expression like "break down" or "silver bullet" — to see how the meaning adapts.',
      },
    ],
    3600_000 * 3,
  ),
  makeDoc(
    'sample-spanish-false-friends',
    'Falsos Amigos en la Oficina',
    'BalanceReader Demo',
    'es',
    'pt',
    'Crônica cotidiana sobre falsos cognatos espanhol–português',
    'História leve em espanhol cheia de falsos amigos (palavras parecidas com o português, mas com sentidos bem diferentes no contexto real).',
    [
      { term: 'oficina', meaning: 'escritório (não oficina mecânica)' },
      { term: 'exquisito', meaning: 'delicioso, refinado ou admirável (não estranho)' },
      { term: 'contestar', meaning: 'responder a uma pergunta ou mensagem' },
      { term: 'acordar', meaning: 'combinar / entrar em acordo (não despertar do sono)' },
      { term: 'largo', meaning: 'comprido / extenso (não largo em largura)' },
    ],
    [
      { text: 'Falsos Amigos en la Oficina', isHeading: true },
      {
        text: 'Cuando Elena llegó por primera vez a su nueva oficina en Madrid, pensó que todo sería fácil porque entendía casi todas las palabras. Sin embargo, antes del mediodía ya había descubierto que el parecido entre idiomas es una trampa elegante.',
      },
      {
        text: 'Durante la pausa, un compañero le recomendó un plato exquisito en la cafetería de la esquina. Elena dudó durante un segundo, pero al probar la sopa comprendió el verdadero sentido de la palabra: algo delicioso y de sabor refinado.',
      },
      {
        text: 'Por la tarde tuvo que contestar decenas de correos y acordar un nuevo horario con el equipo de Lisboa. Aunque el proyecto tenía un camino largo por delante, el grupo decidió avanzar paso a paso y celebrar cada pequeño avance.',
      },
      {
        text: 'Al final del día, Elena comprendió que leer con atención al contexto evita malentendidos divertidos y hace que cada idioma revele su música propia.',
      },
    ],
    3600_000 * 2,
  ),
  makeDoc(
    'sample-portuguese-complex',
    'Epistemologia e Revoluções Científicas',
    'BalanceReader Demo',
    'pt',
    'pt',
    'Filosofia da ciência — leitura de texto denso no idioma nativo',
    'Texto conceitual em português para demonstrar o modo "mesmo idioma": ideal para destravar artigos científicos, livros técnicos e textos filosóficos.',
    [
      { term: 'epistemologia', meaning: 'estudo crítico sobre como o conhecimento científico é construído e validado' },
      { term: 'paradigma', meaning: 'modelo compartilhado de problemas, métodos e teorias em uma época' },
      { term: 'falseabilidade', meaning: 'propriedade de uma teoria poder ser testada e eventualmente refutada' },
      { term: 'anomalia', meaning: 'resultado experimental que resiste às explicações do modelo vigente' },
      { term: 'incomensurabilidade', meaning: 'dificuldade de comparar diretamente teorias que usam conceitos e critérios distintos' },
    ],
    [
      { text: 'Epistemologia e Revoluções Científicas', isHeading: true },
      {
        text: 'No debate contemporâneo da epistemologia, a ciência raramente avança como uma linha reta de descobertas cumulativas. Em vez disso, comunidades de pesquisadores trabalham dentro de um paradigma compartilhado que define quais perguntas são legítimas e quais instrumentos contam como prova.',
      },
      {
        text: 'Ao longo da chamada ciência normal, a falseabilidade funciona como um filtro rigoroso: hipóteses precisam se expor ao risco de errar diante dos experimentos. Contudo, mesmo teorias bem estabelecidas acumulam pequenas discrepâncias que, no início, são tratadas como meras exceções.',
      },
      {
        text: 'Quando uma anomalia persiste e se multiplica, o consenso entra em crise. Surge então uma teoria rival capaz de reorganizar os fatos sob novas premissas conceituais. É nesse momento delicado que aparece o problema da incomensurabilidade: defensores do modelo antigo e do novo podem usar as mesmas palavras — como "massa" ou "espaço" — com significados estruturalmente distintos.',
      },
      {
        text: 'Ler um texto complexo exige reconhecer que termos técnicos carregam a história inteira de uma disciplina. Clique em qualquer conceito acima para consultar sua definição e entender o papel exato que ele cumpre no argumento.',
      },
    ],
    3600_000,
  ),
];
