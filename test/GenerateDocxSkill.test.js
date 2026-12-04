import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { GenerateDocxSkill } from '../src/skills/beta/GenerateDocxSkill.js';

test('generates a DOCX with a break after a cover and collapses consecutive manual breaks', async () =>
{
  const source = `<document name="report">
    <cover><h1>Cover title</h1></cover>
    <page-break />
    <p>First chapter</p>
    <page-break /><page-break />
    <p>Second chapter</p>
  </document>`;
  let output;
  const skill = new GenerateDocxSkill();
  skill.agent = { skills: new Map([['TempFileManagerSkill', {
    _getFile: async () => ({ data: Buffer.from(source) }),
    getFiles: async () => new Map(),
    temp_file_create: async () => {},
    appendBuffer: async ({ data }) => { output = data; },
  }]]) };

  const result = await skill.generate_docx({ sourceName: 'report.xml' }, { streamId: 'test' });
  assert.equal(result.outputTempFileName, 'report.docx');
  const archive = await JSZip.loadAsync(output);
  const xml = await archive.file('word/document.xml').async('string');
  assert.match(xml, /Cover title.*First chapter.*<w:br w:type="page"\/>.*Second chapter/s);
  assert.equal([...xml.matchAll(/<w:br w:type="page"\/>/g)].length, 1);
});
