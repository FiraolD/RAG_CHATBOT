import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  buildBranchKnowledgeExcerpt,
  getBranchDirectory,
  loadBranchDirectory,
  searchBranches,
} from '../server/branchDirectory.ts';
import { knowledgeBase } from '../server/knowledgeBase.ts';

const dataDir = path.resolve(import.meta.dirname, '..', 'data');
loadBranchDirectory(dataDir);
knowledgeBase.load(dataDir);

test('knowledgeBase loads official FAQs and answers English, Amharic, and Afan Oromo queries', () => {
  const stats = knowledgeBase.getStats();
  assert.ok(stats.doc_count > 10, `expected > 10 KB docs, got ${stats.doc_count}`);

  const enRes = knowledgeBase.retrieve('How do I file a motor accident claim?', 4, 'en');
  assert.ok(enRes.sources.length > 0);
  assert.notEqual(enRes.confidence, 'low');

  const amRes = knowledgeBase.retrieve('የመኪና አደጋ የካሳ ጥያቄ እንዴት ማቅረብ እችላለሁ?', 4, 'am');
  assert.ok(amRes.sources.length > 0);

  const omRes = knowledgeBase.retrieve('Gaaffii beenyaa konkolaataa akkamittan dhiyeessa?', 4, 'om');
  assert.ok(omRes.sources.length > 0);
});

test('branchDirectory loads Head Office and branches and supports location/manager search', () => {
  const dir = getBranchDirectory();
  assert.ok(dir.branches.length >= 60, `expected >= 60 branches, got ${dir.branches.length}`);
  assert.ok(dir.headOffice.address.toLowerCase().includes('awash'));

  const boleMatches = searchBranches('Bole', { category: 'all', limit: 10 });
  assert.ok(boleMatches.length > 0, 'expected matches for Bole');

  const excerpt = buildBranchKnowledgeExcerpt('Where is the Adama branch located?');
  assert.ok(excerpt !== null, 'expected branch excerpt for Adama branch question');
  assert.ok(excerpt!.branches.length > 0);
});
