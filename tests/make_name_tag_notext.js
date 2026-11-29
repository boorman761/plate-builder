// Makes tests/fixtures/name-tag-notext.3mf: name-tag.3mf with its editable text record removed and the name
// part called "text_shape", like models where the name was copied in from another project.
// Usage: node tests/make_name_tag_notext.js   (needs jszip)
const path = require('path'), fs = require('fs');
const JSZip = require(process.env.NODE_MODULES ? path.join(process.env.NODE_MODULES, 'jszip') : 'jszip');
(async () => {
  const z = await JSZip.loadAsync(fs.readFileSync(path.join(__dirname, 'fixtures/name-tag.3mf')));
  let ms = await z.file('Metadata/model_settings.config').async('string');
  ms = ms.replace(/\s*<text_info\b[^>]*\/>/g, '');
  // rename the second part (the lettering) to text_shape
  let n = 0; ms = ms.replace(/(<part\s+id="\d+"[^>]*>\s*<metadata key="name" value=")([^"]*)(")/g, (m, a, v, b) => (++n === 2 ? a + 'text_shape' + b : m));
  z.file('Metadata/model_settings.config', ms);
  fs.writeFileSync(path.join(__dirname, 'fixtures/name-tag-notext.3mf'), await z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  console.log(ms.match(/<part[\s\S]*?<\/part>/g).map((p) => p.slice(0, 120)).join('\n'));
})();
