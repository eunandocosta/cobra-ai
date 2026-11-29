'use strict';

// Alguns PDFs perdem a ligadura "fi" na extração: ela volta como S, F, 2, < ou '
// ("ineScaz", "su<ciente", "de2nição", "Identi'cação", "Ssiopatológico"). Sem
// reparo, a IA copia o erro para o enunciado das questões. Só trocamos o caractere
// quando ele é impossível ali em português: maiúscula no meio da palavra, ou S/F
// no início seguido de uma consoante que não forma palavra (St, Sp, Sc, Fl e Fr
// ficam intactos por causa de Staphylococcus, Fluxo, Frequência).
const LOWER = 'a-záàâãéêíóôõúüç';
const IN_WORD = new RegExp(`([${LOWER}])[SF2<]([${LOWER}])`, 'g');
const IN_WORD_APOSTROPHE = new RegExp(`([${LOWER}]{2})'([${LOWER}])`, 'gi');
const START_S = new RegExp(`(^|[^\\p{L}])S([bdfgjlmnqsvxz][${LOWER}])`, 'gu');
const START_F = new RegExp(`(^|[^\\p{L}])F([bdgjmnpqstvxz][${LOWER}])`, 'gu');
// "So"/"Sos" sozinho não existe em português sem acento: é "fio" ("So-guia", "o So de sutura").
const LONE_FIO = /(^|[^\p{L}])S(os?)(?![\p{L}])/gu;
const START_LT = new RegExp(`(^|[^\\p{L}])<([${LOWER}])`, 'gu');

function repairPdfLigatures(value) {
  return String(value || '')
    .replace(IN_WORD, '$1fi$2')
    .replace(IN_WORD_APOSTROPHE, '$1fi$2')
    .replace(START_S, '$1fi$2')
    .replace(START_F, '$1fi$2')
    .replace(START_LT, '$1fi$2')
    .replace(LONE_FIO, '$1fi$2');
}

module.exports = { repairPdfLigatures };
