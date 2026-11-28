// Makes tests/fixtures/name-tag.3mf: a plain tag with "ALEX" as a Bambu Studio text part (like MakerWorld name models).
// Usage: node tests/make_name_tag.js   (needs jszip, opentype.js, clipper-lib and earcut installed)
const path = require('path'), fs = require('fs');
const req = (m) => require(process.env.NODE_MODULES ? path.join(process.env.NODE_MODULES, m) : m);
global.ClipperLib = req('clipper-lib'); global.earcut = req('earcut');
const opentype = req('opentype.js'), JSZip = req('jszip');
const T = require('../core/text3d.js');
const font = opentype.parse(fs.readFileSync(path.join(__dirname, '../web/fonts/LilitaOne-Regular.ttf')).buffer);
const box = (w, h, d) => { const v = [], t = []; for (const z of [0, d]) for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) v.push(x, y, z);
  t.push(0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7); return { verts: v, tris: t }; };
const body = box(70, 24, 3);
const text = T.extrude(T.shapes(T.outlines(font, 'ALEX', 12), 0).map((s) => ({ outer: s.outer.map(([x, y]) => [x - 17, y - 4]), holes: s.holes.map((h) => h.map(([x, y]) => [x - 17, y - 4])) })), 0, 1);
const obj = (id, m) => `  <object id="${id}" type="model">\n   ${T.meshXml(m)}\n  </object>`;
const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021">
 <metadata name="Application">BambuStudio-02.03.00.70</metadata>
 <metadata name="Title">Name tag test</metadata>
 <resources>
${obj(1, body)}
${obj(2, text)}
  <object id="3" type="model">
   <components>
    <component objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
    <component objectid="2" transform="1 0 0 0 1 0 0 0 1 0 0 3"/>
   </components>
  </object>
 </resources>
 <build>
  <item objectid="3" transform="1 0 0 0 1 0 0 0 1 128 128 0" printable="1"/>
 </build>
</model>`;
const settings = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="3">
    <metadata key="name" value="tag"/>
    <metadata key="extruder" value="1"/>
    <part id="1" subtype="normal_part"><metadata key="name" value="tag"/><metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/></part>
    <part id="2" subtype="normal_part"><metadata key="name" value="text_shape"/><metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 3 0 0 0 1"/><metadata key="extruder" value="2"/>
      <text_info text="ALEX" font_name="${process.env.FONT || 'Lilita One'}" font_size="12" thickness="1" bold="0" italic="0" surface_type="0"/></part>
  </object>
  <plate><metadata key="plater_id" value="1"/><model_instance><metadata key="object_id" value="3"/><metadata key="instance_id" value="0"/></model_instance></plate>
</config>`;
const project = { filament_colour: ['#C0392B', '#FFFFFF'], filament_type: ['PLA', 'PLA'], printer_model: 'Bambu Lab P1S', printer_settings_id: 'Bambu Lab P1S 0.4 nozzle', nozzle_diameter: ['0.4'] };
const z = new JSZip();
z.file('3D/3dmodel.model', model); z.file('Metadata/model_settings.config', settings); z.file('Metadata/project_settings.config', JSON.stringify(project));
z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>');
z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>');
z.generateAsync({ type: 'nodebuffer' }).then((b) => { const out = process.argv[2] || path.join(__dirname, 'fixtures', 'name-tag.3mf'); fs.writeFileSync(out, b); console.log('wrote', out, b.length); });
