// Gerador de DOCX (Office Open XML) mínimo, mas válido: capa, folha de rosto, sumário, capítulos com
// estilos Heading1/2/3 (painel de navegação do Word), listas reais, citações. Página 6x9" (padrão KDP brochura).

import { zip } from '../zip.js';
import { parseBlocks, escXml, xmlSafe } from '../md.js';
import { labelsFor, pngSize, rightsLines } from './common.js';
import { TRIMS, ORNAMENTS, sanitizeLayout } from '../layout.js';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const NS = `${W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;

const run = (r, extra = '') => {
  const rpr = `${r.b ? '<w:b/>' : ''}${r.i ? '<w:i/>' : ''}${extra}`;
  return `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${escXml(xmlSafe(r.t))}</w:t></w:r>`;
};
const para = (runs, { style, numId, align, pageBreakBefore, keepNext } = {}) => {
  const ppr = `${style ? `<w:pStyle w:val="${style}"/>` : ''}${keepNext ? '<w:keepNext/>' : ''}${pageBreakBefore ? '<w:pageBreakBefore/>' : ''}${numId ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>` : ''}${align ? `<w:jc w:val="${align}"/>` : ''}`;
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${runs.map((r) => run(r)).join('')}</w:p>`;
};
const text = (t, opts) => para([{ t }], opts);

function imageParagraph(size, usableW, usableH) {
  const widthEmu = Math.round(usableW * 12700);
  const heightEmu = Math.round((widthEmu * size.h) / size.w);
  const maxH = Math.round(usableH * 12700);
  const scale = heightEmu > maxH ? maxH / heightEmu : 1;
  const cx = Math.round(widthEmu * scale), cy = Math.round(heightEmu * scale);
  return `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Capa" descr="Capa do livro"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="cover.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdCover"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

const stylesXml = (layout) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia" w:eastAsia="Georgia"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="312" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:before="2400" w:after="200"/></w:pPr><w:rPr><w:b/><w:sz w:val="56"/><w:szCs w:val="56"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:after="600"/></w:pPr><w:rPr><w:i/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:pageBreakBefore/><w:spacing w:before="480" w:after="280"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:i/><w:sz w:val="25"/><w:szCs w:val="25"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ChapterLabel"><w:name w:val="Chapter Label"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:pageBreakBefore/><w:spacing w:before="1200" w:after="0"/></w:pPr><w:rPr><w:caps/><w:color w:val="666666"/><w:spacing w:val="40"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Body"><w:name w:val="Body"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${layout.indent ? '<w:spacing w:after="0"/><w:ind w:firstLine="397"/>' : ''}<w:jc w:val="${layout.justify ? 'both' : 'left'}"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="BodyFirst"><w:name w:val="Body First"/><w:basedOn w:val="Body"/><w:qFormat/><w:pPr><w:ind w:firstLine="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Small"><w:name w:val="Small"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="60"/></w:pPr><w:rPr><w:color w:val="555555"/><w:sz w:val="17"/><w:szCs w:val="17"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Dedication"><w:name w:val="Dedication"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:before="3600" w:after="120"/></w:pPr><w:rPr><w:i/><w:sz w:val="25"/><w:szCs w:val="25"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TocEntry"><w:name w:val="Toc Entry"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="100"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="567" w:right="567"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/><w:ind w:left="720"/></w:pPr></w:style>
</w:styles>`;

export function buildDocx(book) {
  const lang = book.language || 'pt-BR';
  const L = labelsFor(lang);
  const layout = sanitizeLayout(book.layout);
  const trim = TRIMS[layout.trim];
  const sideT = Math.round(trim.w * 0.125) * 20, topT = Math.round(trim.h * 0.098) * 20, botT = Math.round(trim.h * 0.104) * 20;
  const usableW = trim.w - 2 * (sideT / 20), usableH = trim.h - (topT + botT) / 20 - 20;
  const orn = ORNAMENTS[layout.ornament] || ORNAMENTS.asteriscos;
  const chapters = (book.chapters || []).filter((c) => c && (c.text || '').trim());
  const aboutText = String(book.about || '').trim();
  const body = [];
  const nums = []; // instâncias de numeração decimal (reinicia a cada lista ordenada)
  const files = [];
  const size = pngSize(book.coverPng);
  let bm = 0;

  if (book.coverPng?.length && size) {
    body.push(imageParagraph(size, usableW, usableH));
    body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  }
  body.push(text(xmlSafe(book.title || 'Sem título'), { style: 'Title' }));
  if (book.subtitle) body.push(text(xmlSafe(book.subtitle), { style: 'Subtitle' }));
  body.push(text(`${L.by} ${xmlSafe(book.author || 'Autor')}`, { align: 'center' }));

  // direitos autorais
  body.push(`<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:before="7200"/></w:pPr></w:p>`);
  rightsLines(book, L).forEach((r) => body.push(text(xmlSafe(r), { style: 'Small' })));

  // dedicatória
  const dedication = String(book.dedication || '').trim();
  if (dedication) {
    dedication.split(/\n+/).forEach((r, i) => body.push(`<w:p><w:pPr><w:pStyle w:val="Dedication"/>${i === 0 ? '<w:pageBreakBefore/>' : '<w:spacing w:before="0"/>'}</w:pPr>${run({ t: xmlSafe(r) })}</w:p>`));
  }

  // sumário com links para os capítulos
  body.push(para([{ t: L.contents, b: true }], { style: 'ChapterLabel' }));
  const entries = chapters.map((c, i) => ({ anchor: `cap${i + 1}`, label: `${i + 1}. ${xmlSafe(c.title)}` }));
  if (aboutText) entries.push({ anchor: 'sobre', label: xmlSafe(L.about) });
  entries.forEach((e) => body.push(`<w:p><w:pPr><w:pStyle w:val="TocEntry"/></w:pPr><w:hyperlink w:anchor="${e.anchor}" w:history="1">${run({ t: e.label })}</w:hyperlink></w:p>`));

  // fim da seção de abertura (sem numeração de página); o corpo começa na página 1
  body.push(`<w:p><w:pPr><w:sectPr><w:pgSz w:w="${trim.w * 20}" w:h="${trim.h * 20}"/><w:pgMar w:top="${topT}" w:right="${sideT}" w:bottom="${botT}" w:left="${sideT}" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:pPr></w:p>`);

  const heading = (label, title, anchor) => {
    if (label) body.push(text(label, { style: 'ChapterLabel' }));
    const id = ++bm;
    // Heading1 também tem pageBreakBefore → evita página em branco: sobrescreve com <w:pageBreakBefore w:val="0"/>
    body.push(`<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:pageBreakBefore w:val="${label ? 0 : 1}"/><w:spacing w:before="${label ? 120 : 1200}"/></w:pPr><w:bookmarkStart w:id="${id}" w:name="${anchor}"/>${run({ t: xmlSafe(title) })}<w:bookmarkEnd w:id="${id}"/></w:p>`);
  };
  const blocks = (txt) => {
    let first = true;
    for (const b of parseBlocks(txt)) {
      if (b.t === 'h2') { body.push(para(b.runs, { style: 'Heading2' })); first = true; }
      else if (b.t === 'h3') { body.push(para(b.runs, { style: 'Heading3' })); first = true; }
      else if (b.t === 'p') { body.push(para(b.runs, { style: first ? 'BodyFirst' : 'Body' })); first = false; }
      else if (b.t === 'quote') { body.push(para(b.runs, { style: 'Quote' })); first = true; }
      else if (b.t === 'hr') { body.push(text(orn, { align: 'center' })); first = true; }
      else if (b.t === 'ul' || b.t === 'ol') {
        let numId = 1;
        if (b.t === 'ol') { nums.push(nums.length + 3); numId = nums[nums.length - 1]; }
        b.items.forEach((it) => body.push(para(it, { style: 'ListParagraph', numId })));
        first = true;
      }
    }
  };

  chapters.forEach((c, i) => { heading(`${L.chapter} ${i + 1}`, c.title, `cap${i + 1}`); blocks(c.text); });
  if (aboutText) { heading('', L.about, 'sobre'); blocks(aboutText.split(/\n+/).join('\n\n')); }

  const sect = `<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="${trim.w * 20}" w:h="${trim.h * 20}"/><w:pgMar w:top="${topT}" w:right="${sideT}" w:bottom="${botT}" w:left="${sideT}" w:header="600" w:footer="600" w:gutter="0"/><w:pgNumType w:start="1"/></w:sectPr>`;
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${body.join('')}${sect}</w:body></w:document>`;

  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}>
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
${nums.map((id) => `<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('\n')}
</w:numbering>`;

  const hasCover = book.coverPng?.length && size;
  files.push({ name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${hasCover ? '<Default Extension="png" ContentType="image/png"/>' : ''}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` });
  files.push({ name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` });
  files.push({ name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rIdNum" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${hasCover ? '<Relationship Id="rIdCover" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/cover.png"/>' : ''}</Relationships>` });
  files.push({ name: 'word/document.xml', data: document });
  files.push({ name: 'word/styles.xml', data: stylesXml(layout) });
  files.push({ name: 'word/footer1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="777777"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:color w:val="777777"/><w:sz w:val="18"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:color w:val="777777"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:color w:val="777777"/><w:sz w:val="18"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:color w:val="777777"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>` });
  files.push({ name: 'word/numbering.xml', data: numbering });
  files.push({ name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escXml(xmlSafe(book.title || ''))}</dc:title><dc:creator>${escXml(xmlSafe(book.author || ''))}</dc:creator><dc:language>${escXml(lang)}</dc:language></cp:coreProperties>` });
  if (hasCover) files.push({ name: 'word/media/cover.png', data: book.coverPng });

  return zip(files, { date: book.date });
}
