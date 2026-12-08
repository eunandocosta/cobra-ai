const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'web', 'app.js'), 'utf8');

function extract(name) {
  const m = app.match(new RegExp(`function\\s+${name}\\s*\\(`));
  let depth = 0;
  for (let i = app.indexOf(') {', m.index) + 2; i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(m.index, i + 1);
  }
}

// (A) A cópia em base64 da página sai quando a página já tem link na nuvem.
const drop = new Function(`${extract('dropUploadedImageCopies')}; return dropUploadedImageCopies;`)();
const materials = [{
  clinicalImages: [
    { id: 'p1', src: 'data:image/jpeg;base64,AAAA', imageUrl: 'https://x.supabase.co/p1.jpg' },
    { id: 'p2', src: 'data:image/jpeg;base64,BBBB' },
    { id: 'p3', src: 'https://x/p3.jpg', imageUrl: 'https://x/p3.jpg' }
  ],
  figuras_clinicas: [{ src: 'data:image/png;base64,CCCC', thumbnailUrl: 'https://x/t.png' }]
}, null, 'texto'];
assert.strictEqual(drop(materials), 2, 'solta as duas cópias com link');
assert(!('src' in materials[0].clinicalImages[0]), 'página com link perde o base64');
assert.strictEqual(materials[0].clinicalImages[1].src, 'data:image/jpeg;base64,BBBB', 'sem link na nuvem, mantém a imagem');
assert.strictEqual(materials[0].clinicalImages[2].src, 'https://x/p3.jpg', 'src que já é link fica');
assert(!('src' in materials[0].figuras_clinicas[0]));
assert.strictEqual(drop(null), 0);
assert(/if \(storeName === 'materials'\) dropUploadedImageCopies\(data\);\s*const stored/.test(app), 'limpa ao gravar no IndexedDB');
assert(/if \(storeName === 'materials'\) dropUploadedImageCopies\(data\);\s*resolve/.test(app), 'limpa ao ler do IndexedDB');
assert(app.includes('const { src: _uploadedCopy, ...imageWithoutCopy } = image;'), 'upload não guarda a cópia');

// (B) O quiz monta a caixa só quando a questão aparece (atual e vizinhas).
assert(app.includes('quizBox.__mtBuildQuiz = () => fillQuizBox(quizBox, item);'), 'caixa entra vazia');
const show = extract('showQuizCarouselItem');
assert(show.includes('hydrateQuizBox(boxes[i])'), 'monta a atual e as vizinhas');
assert(extract('setupQuizCarousel').includes('boxes.forEach(hydrateQuizBox)'), 'uma questão só: monta direto');
console.log('memory_safari: ok');
